const { MagnusDB } = require('../');

async function main() {
    // Connect to local MagnusBilling database
    const db = new MagnusDB({
        db: {
            host: '127.0.0.1',
            port: 3306,
            user: 'mbillingUser',
            password: 'your_password',
            database: 'mbilling'
        }
    });

    await db.connect();

    // Get a user
    const user = await db.getUserByUsername('12345');
    console.log('User:', user);

    // List users with pagination
    const { users, total } = await db.listUsers(1, 10, { active: 1 });
    console.log(`Found ${total} active users`);

    // Get user balance
    const balance = await db.getUserBalance('12345');
    console.log(`Balance: $${balance?.credit}`);

    // Get call history
    const history = await db.getCallHistory('12345', 1, 5);
    console.log(`${history.total} total calls`);

    // Get SIP accounts
    const sips = await db.getSipAccounts('12345');
    console.log('SIP accounts:', sips);

    // Get system overview
    const overview = await db.getSystemOverview();
    console.log('System:', overview);

    await db.close();
}

main().catch(console.error);
