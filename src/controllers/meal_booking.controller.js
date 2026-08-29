const { getTenantIdFromQRCode, getStoreSettingDB } = require("../services/settings.service");
const {
  getMealPlanDB,
  createMealBookingsDB,
  getMyBookingsDB,
  cancelBookingDB,
} = require("../services/meal_booking.service");
const socketBridge = require("../utils/socketBridge");

exports.getMealPlan = async (req, res) => {
  try {
    const qrcode = req.params.qrcode;
    const tenantId = await getTenantIdFromQRCode(qrcode);
    if (!tenantId) {
      return res.status(404).json({ success: false, message: "Menu not found" });
    }
    const [plan, storeSettings] = await Promise.all([
      getMealPlanDB(tenantId),
      getStoreSettingDB(tenantId),
    ]);
    return res.status(200).json({ success: true, ...plan, storeName: storeSettings?.store_name });
  } catch (error) {
    console.error("getMealPlan error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

exports.createMealBookings = async (req, res) => {
  try {
    const qrcode = req.params.qrcode;
    const tenantId = await getTenantIdFromQRCode(qrcode);
    if (!tenantId) {
      return res.status(404).json({ success: false, message: "Menu not found" });
    }

    const { customerPhone, customerName, company, bookings } = req.body;
    if (!customerPhone || !Array.isArray(bookings) || bookings.length === 0) {
      return res.status(400).json({
        success: false,
        message: "customerPhone and at least one booking are required",
      });
    }

    const count = await createMealBookingsDB({
      tenantId,
      qrcode,
      customerPhone,
      customerName,
      company,
      bookings,
    });

    return res.status(200).json({
      success: true,
      message: `${count} meal booking(s) confirmed. Cancellation free until 48 hours before each meal.`,
      count,
    });
  } catch (error) {
    console.error("createMealBookings error:", error);
    return res.status(400).json({ success: false, message: error.message });
  }
};

exports.getMyMealBookings = async (req, res) => {
  try {
    const qrcode = req.params.qrcode;
    const tenantId = await getTenantIdFromQRCode(qrcode);
    if (!tenantId) {
      return res.status(404).json({ success: false, message: "Menu not found" });
    }
    const phone = req.query.phone;
    if (!phone) {
      return res.status(400).json({ success: false, message: "phone query param required" });
    }
    const bookings = await getMyBookingsDB(tenantId, phone);
    return res.status(200).json({ success: true, bookings });
  } catch (error) {
    console.error("getMyMealBookings error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

exports.cancelMealBooking = async (req, res) => {
  try {
    const tenantId = await getTenantIdFromQRCode(req.params.qrcode);
    if (!tenantId) {
      return res.status(404).json({ success: false, message: "Menu not found" });
    }
    const bookingId = req.params.id;
    const { phone } = req.body;

    const booking = await cancelBookingDB(tenantId, bookingId, phone);

    socketBridge.emit("meal_cancelled", {
      tenantId,
      bookingId,
      customerPhone: phone,
      company: booking.company,
      mealDate: booking.meal_date,
      mealType: booking.meal_type,
    });

    return res.status(200).json({
      success: true,
      message: "Meal cancelled successfully",
    });
  } catch (error) {
    console.error("cancelMealBooking error:", error);
    const msg =
      error.message === "Cancellation window closed (48h before meal)"
        ? error.message
        : error.message || "Something went wrong";
    return res.status(400).json({ success: false, message: msg });
  }
};
