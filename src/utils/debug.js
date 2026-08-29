const DEBUG = process.env.DEBUG === "true";

exports.debug = (...args) => {
  if (!DEBUG) return;
  const ts = new Date().toISOString().slice(11, 23);
  console.log(`\x1b[36m[DEBUG ${ts}]\x1b[0m`, ...args);
};

Object.defineProperty(exports.debug, "enabled", { get: () => DEBUG });

exports.isDebug = DEBUG;