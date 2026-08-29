const { EventEmitter } = require("events");

// Bridges service-layer events to the Socket.io server in index.js
// (avoids circular imports).
module.exports = new EventEmitter();
