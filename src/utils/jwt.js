// const { CONFIG } = require("../config/index")
const jsonwebtoken = require("jsonwebtoken");
const { CONFIG } = require("../config");

// Validate required config
if (!CONFIG.JWT_SECRET) {
    console.error("FATAL: JWT_SECRET not configured!");
    process.exit(1);
}
if (!CONFIG.FRONTEND_DOMAIN_COOKIE) {
    console.error("FATAL: FRONTEND_DOMAIN_COOKIE not configured!");
    process.exit(1);
}

exports.generateAccessToken = (payload) => {
    const token = jsonwebtoken.sign(payload, CONFIG.JWT_SECRET, {
        expiresIn: CONFIG.JWT_EXPIRY,
        issuer: CONFIG.FRONTEND_DOMAIN_COOKIE
    });
    return token;
};

exports.generateRefreshToken = (payload) => {
    const token = jsonwebtoken.sign(payload, CONFIG.JWT_SECRET, {
        expiresIn: CONFIG.JWT_EXPIRY_REFRESH,
        issuer: CONFIG.FRONTEND_DOMAIN_COOKIE
    });
    return token;
};

exports.verifyToken = (token) => {
    const decodedToken = jsonwebtoken.verify(token, CONFIG.JWT_SECRET, {issuer: CONFIG.FRONTEND_DOMAIN_COOKIE});
    return decodedToken;
};