const { prisma } = require("../config/prisma")
const { deleteKeys } = require("../config/redis")
const { enqueueEmailJob } = require("../queue/email.queue")

/**
 * - Create a new transaction
 * THE 10-STEP TRANSFER FLOW:
     * 1. Validate request
     * 2. Validate idempotency key
     * 3. Check account status
     * 4. Derive sender balance from ledger
     * 5. Create transaction (PENDING)
     * 6. Create DEBIT ledger entry
     * 7. Create CREDIT ledger entry
     * 8. Mark transaction COMPLETED
     * 9. Commit MongoDB session
     * 10. Send email notification
 */

async function createTransaction(req, res) {

    /**
     * 1. Validate request
     */
    const { fromAccount, toAccount, amount, idempotencyKey } = req.body

    if (!fromAccount || !toAccount || !amount || !idempotencyKey) {
        return res.status(400).json({
            message: "FromAccount, toAccount, amount and idempotencyKey are required"
        })
    }

    const fromUserAccount = await prisma.account.findFirst({
        where: {
            id: fromAccount,
            userId: req.user.id
        }
    })

    const toUserAccount = await prisma.account.findUnique({
        where: { id: toAccount }
    })

    if (!fromUserAccount || !toUserAccount) {
        return res.status(400).json({
            message: "Invalid fromAccount or toAccount"
        })
    }

    /**
     * 2. Validate idempotency key
     */

    const isTransactionAlreadyExists = await prisma.transaction.findUnique({
        where: { idempotencyKey }
    })

    if (isTransactionAlreadyExists) {
        if (isTransactionAlreadyExists.status === "COMPLETED") {
            return res.status(200).json({
                message: "Transaction already processed",
                transaction: isTransactionAlreadyExists
            })

        }

        if (isTransactionAlreadyExists.status === "PENDING") {
            return res.status(200).json({
                message: "Transaction is still processing",
            })
        }

        if (isTransactionAlreadyExists.status === "FAILED") {
            return res.status(500).json({
                message: "Transaction processing failed, please retry"
            })
        }

        if (isTransactionAlreadyExists.status === "REVERSED") {
            return res.status(500).json({
                message: "Transaction was reversed, please retry"
            })
        }
    }

    /**
     * 3. Check account status
     */

    if (fromUserAccount.status !== "ACTIVE" || toUserAccount.status !== "ACTIVE") {
        return res.status(400).json({
            message: "Both fromAccount and toAccount must be ACTIVE to process transaction"
        })
    }

    /**
     * 4. Derive sender balance from ledger
     */
    const ledgerSummary = await prisma.ledger.groupBy({
        by: [ "type" ],
        where: { accountId: fromUserAccount.id },
        _sum: { amount: true }
    })
    const totalCredit = ledgerSummary.find((entry) => entry.type === "CREDIT")?._sum.amount || 0
    const totalDebit = ledgerSummary.find((entry) => entry.type === "DEBIT")?._sum.amount || 0
    const balance = totalCredit - totalDebit

    if (balance < amount) {
        return res.status(400).json({
            message: `Insufficient balance. Current balance is ${balance}. Requested amount is ${amount}`
        })
    }

    let transaction;
    try {
        transaction = await prisma.$transaction(async (tx) => {
            const createdTransaction = await tx.transaction.create({
                data: {
                    fromAccountId: fromAccount,
                    toAccountId: toAccount,
                    amount,
                    idempotencyKey,
                    status: "PENDING"
                }
            })

            await tx.ledger.create({
                data: {
                    accountId: fromAccount,
                    amount,
                    transactionId: createdTransaction.id,
                    type: "DEBIT"
                }
            })

            await tx.ledger.create({
                data: {
                    accountId: toAccount,
                    amount,
                    transactionId: createdTransaction.id,
                    type: "CREDIT"
                }
            })

            return await tx.transaction.update({
                where: { id: createdTransaction.id },
                data: { status: "COMPLETED" }
            })
        })

        await deleteKeys([
            `balance:${fromAccount}`,
            `balance:${toAccount}`
        ])
    } catch (error) {

        return res.status(400).json({
            message: "Transaction is Pending due to some issue, please retry after sometime",
        })

    }
    /**
     * 10. Send email notification
     */
    await enqueueEmailJob("transaction-email", {
        userEmail: req.user.email,
        name: req.user.name,
        amount,
        toAccount
    })

    return res.status(201).json({
        message: "Transaction completed successfully",
        transaction: transaction
    })

}

async function createInitialFundsTransaction(req, res) {
    const { toAccount, amount, idempotencyKey } = req.body

    if (!toAccount || !amount || !idempotencyKey) {
        return res.status(400).json({
            message: "toAccount, amount and idempotencyKey are required"
        })
    }

    const toUserAccount = await prisma.account.findUnique({
        where: { id: toAccount }
    })

    if (!toUserAccount) {
        return res.status(400).json({
            message: "Invalid toAccount"
        })
    }

    const fromUserAccount = await prisma.account.findFirst({
        where: { userId: req.user.id }
    })

    if (!fromUserAccount) {
        return res.status(400).json({
            message: "System user account not found"
        })
    }


    const transaction = await prisma.$transaction(async (tx) => {
        const createdTransaction = await tx.transaction.create({
            data: {
                fromAccountId: fromUserAccount.id,
                toAccountId: toAccount,
                amount,
                idempotencyKey,
                status: "PENDING"
            }
        })

        await tx.ledger.create({
            data: {
                accountId: fromUserAccount.id,
                amount,
                transactionId: createdTransaction.id,
                type: "DEBIT"
            }
        })

        await tx.ledger.create({
            data: {
                accountId: toAccount,
                amount,
                transactionId: createdTransaction.id,
                type: "CREDIT"
            }
        })

        return await tx.transaction.update({
            where: { id: createdTransaction.id },
            data: { status: "COMPLETED" }
        })
    })

    await deleteKeys([
        `balance:${fromUserAccount.id}`,
        `balance:${toAccount}`
    ])

    return res.status(201).json({
        message: "Initial funds transaction completed successfully",
        transaction: transaction
    })


}

module.exports = {
    createTransaction,
    createInitialFundsTransaction
}

