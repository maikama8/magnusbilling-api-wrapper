const { MagnusDB } = require('../');

async function main() {
    // Connect to remote MagnusBilling via SSH tunnel
    const db = new MagnusDB({
        db: {
            user: 'mbillingUser',
            password: 'your_db_password',
            database: 'mbilling'
        },
        ssh: {
            host: '51.79.68.0',
            username: 'debian',
            password: 'your_ssh_password'
        }
    });

    await db.connect();

    // All methods work the same whether local or SSH
    const stats = await db.getUserStats();
    console.log(`Total users: ${stats.total}, Active: ${stats.active}`);

    const onlineCalls = await db.getOnlineCallsCount();
    console.log(`Online calls: ${onlineCalls}`);

    await db.close();
}

main().catch(console.error);
