const { Worker } = require("bullmq")
const emailService = require("../services/email.service")
const { EMAIL_QUEUE_NAME } = require("./email.queue")
const { getQueueRedisConnection } = require("../config/redis")

function startEmailWorker() {
    const worker = new Worker(
        EMAIL_QUEUE_NAME,
        async (job) => {
            const { name, data } = job

            if (name === "registration-email") {
                await emailService.sendRegistrationEmail(data.userEmail, data.name)
                return
            }

            if (name === "transaction-email") {
                await emailService.sendTransactionEmail(data.userEmail, data.name, data.amount, data.toAccount)
            }
        },
        {
            connection: getQueueRedisConnection()
        }
    )

    worker.on("failed", (job, err) => {
        console.error(`Email job failed (${job?.name}):`, err.message)
    })

    worker.on("completed", (job) => {
        console.log(`Email job completed (${job.name})`)
    })
}

module.exports = {
    startEmailWorker
}
