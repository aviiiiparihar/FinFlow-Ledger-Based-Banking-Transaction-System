const { Queue } = require("bullmq")
const { getQueueRedisConnection } = require("../config/redis")

const EMAIL_QUEUE_NAME = "email-queue"

const emailQueue = new Queue(EMAIL_QUEUE_NAME, {
    connection: getQueueRedisConnection()
})

async function enqueueEmailJob(type, payload) {
    await emailQueue.add(type, payload, {
        attempts: 3,
        backoff: {
            type: "exponential",
            delay: 2000
        },
        removeOnComplete: 100,
        removeOnFail: 100
    })
}

module.exports = {
    EMAIL_QUEUE_NAME,
    enqueueEmailJob
}
