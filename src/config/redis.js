const { createClient } = require("redis")
const IORedis = require("ioredis")

let redisClient = null
let queueRedisConnection = null

async function connectToRedis() {
    if (redisClient?.isOpen) {
        return redisClient
    }

    const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379"
    redisClient = createClient({ url: redisUrl })

    redisClient.on("error", (error) => {
        console.error("Redis error:", error.message)
    })

    try {
        await redisClient.connect()
        console.log("Server is connected to Redis")
        return redisClient
    } catch (error) {
        console.error("Error connecting to Redis:", error.message)
        redisClient = null
        return null
    }
}

function getRedisClient() {
    if (!redisClient?.isOpen) {
        return null
    }

    return redisClient
}

function getQueueRedisConnection() {
    if (queueRedisConnection) {
        return queueRedisConnection
    }

    const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379"
    queueRedisConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null })
    queueRedisConnection.on("error", (error) => {
        console.error("Queue Redis error:", error.message)
    })

    return queueRedisConnection
}

async function getValue(key) {
    const client = getRedisClient()
    if (!client) return null

    try {
        return await client.get(key)
    } catch (error) {
        console.error("Redis GET failed:", error.message)
        return null
    }
}

async function setValueWithTTL(key, value, ttlSeconds) {
    const client = getRedisClient()
    if (!client) return

    try {
        await client.set(key, value, { EX: ttlSeconds })
    } catch (error) {
        console.error("Redis SET failed:", error.message)
    }
}

async function deleteKeys(keys) {
    const client = getRedisClient()
    if (!client || !Array.isArray(keys) || keys.length === 0) return

    try {
        await client.del(keys)
    } catch (error) {
        console.error("Redis DEL failed:", error.message)
    }
}

module.exports = {
    connectToRedis,
    getQueueRedisConnection,
    getValue,
    setValueWithTTL,
    deleteKeys
}
