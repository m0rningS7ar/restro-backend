// Polyfill: Node.js v25 removed SlowBuffer, which breaks buffer-equal-constant-time (jsonwebtoken dep)
const _bufModule = require('buffer');
if (!_bufModule.SlowBuffer) {
  _bufModule.SlowBuffer = Buffer;
}

const app = require("./src/app");

const { createServer } = require("http");
const { Server } = require("socket.io");
const { CONFIG } = require("./src/config");
const { debug, isDebug } = require("./src/utils/debug");
const socketBridge = require("./src/utils/socketBridge");
const { getTenantIdFromQRCode } = require("./src/services/settings.service");

const PORT = process.env.PORT || 3000;

console.log(`Starting server on PORT: ${PORT}`);
console.log(`Frontend domain: ${CONFIG.FRONTEND_DOMAIN}`);
console.log(`Cookie domain: ${CONFIG.FRONTEND_DOMAIN_COOKIE}`);
console.log(`NODE_ENV: ${process.env.NODE_ENV || 'development'}`);
if (isDebug) console.log(`DEBUG MODE: ON (SQL queries, request bodies, socket events)`);
else console.log(`DEBUG MODE: off (set DEBUG=true in .env to enable)`);

const httpServer = createServer(app);
const io = new Server(httpServer, { 
    cors: {
        credentials: true,
        origin: CONFIG.FRONTEND_DOMAIN,
        methods: ["GET", "POST"],
    }
});

io.on("connection", (socket)=>{
    console.log(`Socket connected: ${socket.id}`);

    socket.on('authenticate', async (tenantId) => {
        socket.join(tenantId); // Join the room for the restaurant
        console.log(`Socket ${socket.id} joined tenant room: ${tenantId}`);
    });

    socket.on("new_order_backend", (payload, tenantId)=>{
        debug("socket:new_order_backend", `tenant=${tenantId}`, JSON.stringify(payload).slice(0, 200));
        socket.to(tenantId).emit("new_order", payload);
    })

    socket.on("new_qrorder_backend", async (payload, qrcode)=>{
        try {
            const tenantId = await getTenantIdFromQRCode(qrcode);
            debug("socket:new_qrorder_backend", `qrcode=${qrcode} tenant=${tenantId}`, JSON.stringify(payload).slice(0, 200));
            socket.to(tenantId).emit("new_qrorder", payload);
        } catch (error) {
            console.error("QR order error:", error);
        }
    })

    socket.on("order_update_backend", (payload, tenantId)=>{
        debug("socket:order_update_backend", `tenant=${tenantId}`, JSON.stringify(payload).slice(0, 200));
        socket.to(tenantId).emit("order_update", payload);
    })

    socket.on("new_qrorder_backend", async (payload, qrcode)=>{
        try {
            const tenantId = await getTenantIdFromQRCode(qrcode);
            socket.to(tenantId).emit("new_qrorder", payload);
        } catch (error) {
            console.error("QR order error:", error);
        }
    })

    socket.on("order_update_backend", (payload, tenantId)=>{
        socket.to(tenantId).emit("order_update", payload);
    })

    socket.on("disconnect", () => {
        console.log(`Socket disconnected: ${socket.id}`);
    });
});

socketBridge.on("meal_cancelled", (payload) => {
    debug("socket:meal_cancelled -> tenant room", payload.tenantId);
    io.to(String(payload.tenantId)).emit("meal_cancelled", payload);
});

httpServer.listen(PORT, () => {
    console.log(`Server started on port ${PORT}`);
});

// app.listen(PORT, ()=>{
//     console.log(`Server Started on PORT: ${PORT}`);
// });