require("dotenv").config()

const app = require("./src/app")
const { connectToDB } = require("./src/config/prisma")
const { connectToRedis } = require("./src/config/redis")
const { startEmailWorker } = require("./src/queue/email.worker")

connectToDB()
connectToRedis()
startEmailWorker()

app.listen(3000, () => {
    console.log("Server is running on port 3000")
})