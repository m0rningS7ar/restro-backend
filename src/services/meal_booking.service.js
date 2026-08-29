const { getMySqlPromiseConnection } = require("../config/mysql.db");
const { escape } = require("mysql2");

const MEAL_TIMES = {
  breakfast: "08:00:00",
  lunch: "12:30:00",
  evening_snacks: "16:30:00",
  dinner: "19:30:00",
};

const CANCEL_WINDOW_HOURS = 48;

function isValidMealType(type) {
  return Object.prototype.hasOwnProperty.call(MEAL_TIMES, type);
}

function cutoffDateTime(mealDate, mealType) {
  const serving = new Date(`${mealDate}T${MEAL_TIMES[mealType] || MEAL_TIMES.lunch}`);
  return new Date(serving.getTime() - CANCEL_WINDOW_HOURS * 3600 * 1000);
}

async function markAutoPaidDB(tenantId) {
  const conn = await getMySqlPromiseConnection();
  try {
    await conn.query(
      `UPDATE meal_bookings
       SET status = 'auto_paid', auto_paid_at = NOW()
       WHERE tenant_id = ? AND status = 'booked'
         AND (TIMESTAMP(meal_date, ELT(FIELD(meal_type,'breakfast','lunch','evening_snacks','dinner'), '08:00:00','12:30:00','16:30:00','19:30:00')) - INTERVAL ? HOUR) < NOW()`,
      [tenantId, CANCEL_WINDOW_HOURS]
    );
  } finally {
    conn.release();
  }
}

exports.getMealPlanDB = async (tenantId) => {
  const conn = await getMySqlPromiseConnection();
  try {
    const [categories] = await conn.query(
      `SELECT id, title FROM categories WHERE tenant_id = ? AND is_enabled = 1 ORDER BY id`,
      [tenantId]
    );
    const [items] = await conn.query(
      `SELECT id, title AS name, category FROM menu_items WHERE tenant_id = ? ORDER BY id`,
      [tenantId]
    );
    // prices intentionally stripped - corporate billing hides item pricing
    return { categories, menuItems: items };
  } finally {
    conn.release();
  }
};

exports.createMealBookingsDB = async ({
  tenantId,
  qrcode,
  customerPhone,
  customerName,
  company,
  bookings,
}) => {
  const conn = await getMySqlPromiseConnection();
  try {
    const valid = bookings.filter(
      (b) =>
        /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") &&
        isValidMealType(b.mealType) &&
        Array.isArray(b.itemIds) &&
        b.itemIds.length > 0
    );
    if (!valid.length) throw new Error("No valid bookings provided");

    const now = Date.now();
    for (const b of valid) {
      if (cutoffDateTime(b.date, b.mealType).getTime() < now) {
        throw new Error(
          `Booking for ${b.date} (${b.mealType}) is inside the 48-hour lock window`
        );
      }
    }

    const itemIds = [...new Set(valid.flatMap((b) => b.itemIds))];
    const [itemRows] = await conn.query(
      `SELECT id, title, price FROM menu_items WHERE tenant_id = ? AND id IN (?)`,
      [tenantId, itemIds]
    );
    const itemMap = Object.fromEntries(itemRows.map((r) => [r.id, r]));

    const rows = valid.map((b) => {
      const resolved = b.itemIds
        .map((id) => itemMap[id])
        .filter(Boolean)
        .map((r) => ({ id: r.id, name: r.title }));
      const total = b.itemIds.reduce((s, id) => s + Number(itemMap[id]?.price || 0), 0);
      return [
        tenantId,
        qrcode,
        customerPhone,
        customerName || null,
        company || null,
        b.date,
        b.mealType,
        JSON.stringify(resolved),
        total,
      ];
    });

    const [result] = await conn.query(
      `INSERT INTO meal_bookings
       (tenant_id, qrcode, customer_phone, customer_name, company, meal_date, meal_type, item_ids, total)
       VALUES ?`,
      [rows]
    );

    return result.affectedRows;
  } finally {
    conn.release();
  }
};

exports.getMyBookingsDB = async (tenantId, phone) => {
  await markAutoPaidDB(tenantId);
  const conn = await getMySqlPromiseConnection();
  try {
    const [rows] = await conn.query(
      `SELECT id, meal_date, meal_type, item_ids, status, cancelled_at,
              (TIMESTAMP(meal_date, ELT(FIELD(meal_type,'breakfast','lunch','evening_snacks','dinner'), '08:00:00','12:30:00','16:30:00','19:30:00')) - INTERVAL ? HOUR) AS cancel_until,
              (status = 'booked' AND (TIMESTAMP(meal_date, ELT(FIELD(meal_type,'breakfast','lunch','evening_snacks','dinner'), '08:00:00','12:30:00','16:30:00','19:30:00')) - INTERVAL ? HOUR) >= NOW()) AS can_cancel
       FROM meal_bookings
       WHERE tenant_id = ? AND customer_phone = ?
       ORDER BY meal_date ASC, FIELD(meal_type,'breakfast','lunch','evening_snacks','dinner')`,
      [CANCEL_WINDOW_HOURS, CANCEL_WINDOW_HOURS, tenantId, phone]
    );
    return rows.map((r) => ({
      ...r,
      items: typeof r.item_ids === "string" ? JSON.parse(r.item_ids) : r.item_ids,
      item_ids: undefined,
      can_cancel: !!r.can_cancel,
    }));
  } finally {
    conn.release();
  }
};

exports.cancelBookingDB = async (tenantId, bookingId, phone) => {
  const conn = await getMySqlPromiseConnection();
  try {
    const [rows] = await conn.query(
      `SELECT id, customer_phone, status, company, meal_date, meal_type,
              (TIMESTAMP(meal_date, ELT(FIELD(meal_type,'breakfast','lunch','evening_snacks','dinner'), '08:00:00','12:30:00','16:30:00','19:30:00')) - INTERVAL ? HOUR) AS cancel_until
       FROM meal_bookings WHERE id = ? AND tenant_id = ? LIMIT 1`,
      [CANCEL_WINDOW_HOURS, bookingId, tenantId]
    );
    const booking = rows[0];
    if (!booking) throw new Error("Booking not found");
    if (booking.customer_phone !== phone) throw new Error("Not your booking");
    if (booking.status !== "booked") throw new Error(`Booking already ${booking.status}`);
    if (new Date(booking.cancel_until) < new Date())
      throw new Error("Cancellation window closed (48h before meal)");

    await conn.query(`UPDATE meal_bookings SET status='cancelled', cancelled_at=NOW() WHERE id=?`, [
      bookingId,
    ]);

    return booking;
  } finally {
    conn.release();
  }
};

exports.getCompanyMonthlyBillsDB = async (tenantId, month) => {
  const conn = await getMySqlPromiseConnection();
  try {
    const sql = `
        SELECT
            c.company,
            COUNT(DISTINCT o.id) AS order_count,
            COUNT(DISTINCT c.phone) AS employee_count,
            COALESCE(SUM(i.sub_total), 0) AS sub_total,
            COALESCE(SUM(i.tax_total), 0) AS tax_total,
            COALESCE(SUM(i.service_charge_total), 0) AS service_charge_total,
            COALESCE(SUM(i.total), 0) AS total
        FROM customers c
        JOIN orders o
            ON o.customer_id = c.phone AND o.tenant_id = c.tenant_id
        JOIN invoices i
            ON i.id = o.invoice_id AND i.tenant_id = o.tenant_id
        WHERE
            c.tenant_id = ?
            AND c.company IS NOT NULL AND c.company != ''
            AND o.status = 'completed'
            AND DATE_FORMAT(o.date, '%Y-%m') = ?
        GROUP BY c.company
        ORDER BY total DESC;
        `;
    const [result] = await conn.query(sql, [tenantId, month]);
    return result;
  } finally {
    conn.release();
  }
};

exports.getMealBillSummaryByCompanyDB = async (tenantId, month) => {
  await markAutoPaidDB(tenantId);
  const conn = await getMySqlPromiseConnection();
  try {
    const [rows] = await conn.query(
      `SELECT company, COUNT(*) AS meal_count, COALESCE(SUM(total),0) AS meal_total
       FROM meal_bookings
       WHERE tenant_id = ? AND company IS NOT NULL AND company != ''
         AND status = 'auto_paid'
         AND DATE_FORMAT(meal_date, '%Y-%m') = ?
       GROUP BY company`,
      [tenantId, month]
    );
    return rows;
  } finally {
    conn.release();
  }
};
