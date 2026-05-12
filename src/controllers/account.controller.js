const { prisma } = require("../config/prisma")
const { getValue, setValueWithTTL } = require("../config/redis")


async function createAccountController(req, res) {

    const user = req.user;

    const account = await prisma.account.create({
        data: {
            userId: user.id
        }
    })

    res.status(201).json({
        account
    })

}

async function getUserAccountsController(req, res) {

    const accounts = await prisma.account.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: "desc" }
    })

    res.status(200).json({
        accounts
    })
}

async function getAccountBalanceController(req, res) {
    const { accountId } = req.params;

    const account = await prisma.account.findFirst({
        where: {
            id: accountId,
            userId: req.user.id
        }
    })

    if (!account) {
        return res.status(404).json({
            message: "Account not found"
        })
    }

    const cacheKey = `balance:${account.id}`
    const cachedBalance = await getValue(cacheKey)

    if (cachedBalance !== null) {
        return res.status(200).json({
            accountId: account.id,
            balance: Number(cachedBalance),
            source: "redis-cache"
        })
    }

    const ledgerSummary = await prisma.ledger.groupBy({
        by: [ "type" ],
        where: { accountId: account.id },
        _sum: { amount: true }
    })

    const totalCredit = ledgerSummary.find((entry) => entry.type === "CREDIT")?._sum.amount || 0
    const totalDebit = ledgerSummary.find((entry) => entry.type === "DEBIT")?._sum.amount || 0
    const balance = totalCredit - totalDebit

    await setValueWithTTL(cacheKey, String(balance), 120)

    res.status(200).json({
        accountId: account.id,
        balance: balance,
        source: "database"
    })
}


module.exports = {
    createAccountController,
    getUserAccountsController,
    getAccountBalanceController
}