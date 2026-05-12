const jwt = require("jsonwebtoken")
const { prisma } = require("../config/prisma")
const { getValue, setValueWithTTL } = require("../config/redis")



async function authMiddleware(req, res, next) {

    const token = req.cookies.token || req.headers.authorization?.split(" ")[ 1 ]

    if (!token) {
        return res.status(401).json({
            message: "Unauthorized access, token is missing"
        })
    }

    const isBlacklistedInCache = await getValue(`blacklist:${token}`)
    if (isBlacklistedInCache) {
        return res.status(401).json({
            message: "Unauthorized access, token is invalid"
        })
    }

    const isBlacklisted = await prisma.tokenBlacklist.findUnique({
        where: { token }
    })

    if (isBlacklisted) {
        await setValueWithTTL(`blacklist:${token}`, "1", 60 * 60 * 24 * 3)
        return res.status(401).json({
            message: "Unauthorized access, token is invalid"
        })
    }

    try {

        const decoded = jwt.verify(token, process.env.JWT_SECRET)

        const user = await prisma.user.findUnique({
            where: { id: decoded.userId }
        })

        if (!user) {
            return res.status(401).json({
                message: "Unauthorized access, token is invalid"
            })
        }

        req.user = user

        return next()

    } catch (err) {
        return res.status(401).json({
            message: "Unauthorized access, token is invalid"
        })
    }
}
async function authSystemUserMiddleware(req, res, next) {

    const token = req.cookies.token || req.headers.authorization?.split(" ")[ 1 ]

    if (!token) {
        return res.status(401).json({
            message: "Unauthorized access, token is missing"
        })
    }

    const isBlacklistedInCache = await getValue(`blacklist:${token}`)
    if (isBlacklistedInCache) {
        return res.status(401).json({
            message: "Unauthorized access, token is invalid"
        })
    }

    const isBlacklisted = await prisma.tokenBlacklist.findUnique({
        where: { token }
    })

    if (isBlacklisted) {
        await setValueWithTTL(`blacklist:${token}`, "1", 60 * 60 * 24 * 3)
        return res.status(401).json({
            message: "Unauthorized access, token is invalid"
        })
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET)

        const user = await prisma.user.findUnique({
            where: { id: decoded.userId }
        })

        if (!user) {
            return res.status(401).json({
                message: "Unauthorized access, token is invalid"
            })
        }

        if (!user.systemUser) {
            return res.status(403).json({
                message: "Forbidden access, not a system user"
            })
        }

        req.user = user

        return next()
    }
    catch (err) {
        return res.status(401).json({
            message: "Unauthorized access, token is invalid"
        })
    }

}

module.exports = {
    authMiddleware,
    authSystemUserMiddleware
}