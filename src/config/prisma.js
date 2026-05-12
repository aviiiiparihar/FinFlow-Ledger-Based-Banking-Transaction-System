const { PrismaClient } = require("@prisma/client")

const prisma = new PrismaClient()

async function connectToDB() {
    try {
        await prisma.$connect()
        console.log("Server is connected to PostgreSQL")
    } catch (error) {
        console.error("Error connecting to PostgreSQL:", error.message)
        process.exit(1)
    }
}

module.exports = {
    prisma,
    connectToDB
}
