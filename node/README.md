# MagnusBilling Node.js Wrapper

A lightweight Node.js database client for [MagnusBilling](https://www.magnusbilling.org/) VoIP platform. Query users, CDRs, SIP accounts, DIDs, plans, rates, trunks, and more directly from the MagnusBilling MySQL database.

**Author:** [Zarachtech](https://github.com/maikama8)

## Installation

```bash
npm install magnusbilling-node
```

For remote connections via SSH tunnel:

```bash
npm install magnusbilling-node ssh2
```

## Quick Start

```javascript
const { MagnusDB } = require('magnusbilling-node');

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

const user = await db.getUserByUsername('12345');
console.log(user.credit);

await db.close();
```

## Configuration

### Config Object

```javascript
const db = new MagnusDB({
    db: {
        host: '127.0.0.1',       // MySQL host
        port: 3306,               // MySQL port
        user: 'mbillingUser',     // MySQL user
        password: 'secret',       // MySQL password
        database: 'mbilling',     // Database name
        connectionLimit: 10       // Connection pool size
    },
    ssh: {                        // Optional - for remote connections
        host: '51.79.68.0',       // SSH server
        port: 22,                 // SSH port
        username: 'debian',       // SSH user
        password: 'secret',       // SSH password (or use privateKey)
        privateKey: fs.readFileSync('/path/to/key')  // SSH key
    },
    logger: console,              // Optional logger (must have info/warn/error)
    defaultPlanId: 3              // Default plan for new users
});
```

### Environment Variables

If no config is passed, the wrapper reads from environment variables:

| Variable | Description | Default |
|----------|-------------|---------|
| `MAGNUS_DB_HOST` | MySQL host | `127.0.0.1` |
| `MAGNUS_DB_LOCAL_PORT` | MySQL port | `3306` |
| `MAGNUS_DB_USER` | MySQL user | — |
| `MAGNUS_DB_PASS` | MySQL password | — |
| `MAGNUS_DB_NAME` | Database name | `mbilling` |
| `MAGNUS_SSH_HOST` | SSH host | `MAGNUS_DB_HOST` |
| `MAGNUS_SSH_PORT` | SSH port | `22` |
| `MAGNUS_SSH_USER` | SSH username | — |
| `MAGNUS_SSH_PASS` | SSH password | — |
| `DEFAULT_PLAN_ID` | Default plan ID | `1` |

```javascript
// Uses env vars automatically
const db = new MagnusDB();
await db.connect();
```

## Connection Modes

### Local (on the MagnusBilling server)

```javascript
const db = new MagnusDB({
    db: { host: '127.0.0.1', port: 3306, user: 'root', password: 'secret' }
});
```

### Remote via SSH Tunnel

```javascript
const db = new MagnusDB({
    db: { user: 'mbillingUser', password: 'dbpass' },
    ssh: { host: '51.79.68.0', username: 'debian', password: 'sshpass' }
});
```

The SSH tunnel is created automatically — no manual setup needed. Requires the `ssh2` package.

## API Reference

### Connection

| Method | Description |
|--------|-------------|
| `connect()` | Connect to the database |
| `close()` | Close the connection |
| `query(sql, params)` | Execute a raw SQL query |

### Users

#### `getUserByUsername(username)`

Get a user by their username.

```javascript
const user = await db.getUserByUsername('12345');
// { id: 1, username: '12345', credit: 25.50, active: 1, ... }
```

#### `getUserById(id)`

Get a user by their database ID.

```javascript
const user = await db.getUserById(1);
```

#### `getUserBalance(username)`

Get a user's balance information.

```javascript
const balance = await db.getUserBalance('12345');
// { id: 1, username: '12345', credit: 25.50, creditlimit: 0, ... }
```

#### `listUsers(page, limit, filter)`

List users with pagination and optional filters.

```javascript
// List active users
const result = await db.listUsers(1, 10, { active: 1 });
// { users: [...], total: 150, page: 1, totalPages: 15 }

// Search by name
const result = await db.listUsers(1, 10, { search: 'john' });

// Filter by group
const result = await db.listUsers(1, 10, { id_group: 3 });
```

#### `createUser(userData)`

Create a new user. Username and calling card PIN are auto-generated.

```javascript
const user = await db.createUser({
    password: 'secret123',
    firstname: 'John',
    lastname: 'Doe',
    email: 'john@example.com',
    id_group: 3,        // 1=Admin, 2=Agent, 3=Client
    id_plan: 3,
    credit: 10.00
});
// { id: 42, username: '57832', credit: 10, ... }
```

#### `updateUserCredit(userId, amount, description)`

Add or deduct credit. Use negative amount to deduct.

```javascript
// Add $10
await db.updateUserCredit(42, 10.00, 'Monthly top-up');

// Deduct $5
await db.updateUserCredit(42, -5.00, 'Service charge');
```

#### `setUserActive(userId, active)`

Activate or deactivate a user account.

```javascript
await db.setUserActive(42, false);  // Deactivate
await db.setUserActive(42, true);   // Activate
```

#### `resetPassword(userId, newPassword)`

Reset a user's password (SHA1 hashed).

```javascript
await db.resetPassword(42, 'newpassword123');
```

#### `updateUserFields(userId, fields)`

Update user profile fields.

```javascript
await db.updateUserFields(42, {
    firstname: 'Jane',
    lastname: 'Smith',
    email: 'jane@example.com',
    phone: '+1234567890',
    country: 'US',
    city: 'New York'
});
```

#### `getUserStats()`

Get aggregate user statistics.

```javascript
const stats = await db.getUserStats();
// { total: 500, active: 420, inactive: 80, totalCredit: 12500.00 }
```

#### `getUsersByParent(parentUserId, page, limit)`

Get sub-users of a reseller account.

```javascript
const result = await db.getUsersByParent(1, 1, 10);
// { users: [...], total: 25, page: 1, totalPages: 3 }
```

#### `isUsernameTaken(username)`

Check if a username exists.

```javascript
const taken = await db.isUsernameTaken('12345');  // true/false
```

#### `generateUsername()`

Generate a unique random 5-digit username.

```javascript
const username = await db.generateUsername();  // '57832'
```

#### `generateCallingCardPin()`

Generate a unique random 6-digit PIN.

```javascript
const pin = await db.generateCallingCardPin();  // 483927
```

### Authentication

#### `verifyPassword(username, password)`

Verify a user's password.

```javascript
const result = await db.verifyPassword('12345', 'secret');
// { valid: true, user: { id: 42, username: '12345', role: 'client', credit: 25.50 } }
// { valid: false, message: 'Invalid password' }
```

#### `getRoleName(idGroup)`

Get role name from group ID.

```javascript
db.getRoleName(1);  // 'admin'
db.getRoleName(2);  // 'agent'
db.getRoleName(3);  // 'client'
```

### CDR / Call History

#### `getCallHistory(username, page, limit, filters)`

Get call history for a user.

```javascript
const history = await db.getCallHistory('12345', 1, 10, {
    dateFrom: '2025-01-01',
    dateTo: '2025-12-31',
    destination: 'United States'
});
// { cdr: [...], total: 500, page: 1, totalPages: 50, hasMore: true }
```

#### `searchCDR(filters, page, limit)`

Search CDR records across all users.

```javascript
const results = await db.searchCDR({
    username: '12345',
    calledstation: '1555',
    dateFrom: '2025-01-01'
}, 1, 20);
```

#### `getCDRStats()`

Get aggregate CDR statistics.

```javascript
const stats = await db.getCDRStats();
// { totalCalls: 50000, totalDuration: 1200000, totalBilled: 5000.00,
//   todayCalls: 150, todayRevenue: 75.00 }
```

### Online Calls

#### `getOnlineCalls(username?)`

Get currently active calls. Optionally filter by username.

```javascript
const all = await db.getOnlineCalls();
const forUser = await db.getOnlineCalls('12345');
// { calls: [...], total: 5 }
```

#### `getOnlineCallsForUser(username)`

Get online calls for a specific user.

```javascript
const result = await db.getOnlineCallsForUser('12345');
```

#### `getOnlineCallsCount()`

Get the total count of online calls.

```javascript
const count = await db.getOnlineCallsCount();  // 42
```

### SIP Accounts

#### `getSipAccounts(username)`

Get SIP accounts for a user.

```javascript
const sips = await db.getSipAccounts('12345');
// [{ id: 1, name: '12345', secret: 'abc123', host: 'dynamic', callerid: '', ... }]
```

#### `getAllSipAccounts(page, limit)`

Get all SIP accounts with pagination.

```javascript
const result = await db.getAllSipAccounts(1, 20);
// { sips: [...], total: 500, page: 1, totalPages: 25 }
```

#### `updateCallerID(sipId, callerid)`

Update the caller ID for a SIP account.

```javascript
await db.updateCallerID(1, '+15551234567');
```

#### `createSipAccount(userId, sipName, sipSecret)`

Create a new SIP account.

```javascript
const sip = await db.createSipAccount(42, '57832', 'randomsecret');
// { id: 100, name: '57832', secret: 'randomsecret' }
```

### DIDs

#### `getUserDIDs(username)`

Get DIDs assigned to a user.

```javascript
const dids = await db.getUserDIDs('12345');
```

#### `getAvailableDIDs(page, limit, country?)`

Browse available (unassigned) DIDs.

```javascript
const result = await db.getAvailableDIDs(1, 10, 'US');
// { dids: [...], total: 100, page: 1, totalPages: 10, hasMore: true }
```

#### `getAllDIDs(page, limit)`

Get all DIDs with pagination.

```javascript
const result = await db.getAllDIDs(1, 20);
```

### Plans

#### `getUserPlan(username)`

Get the plan assigned to a user.

```javascript
const plan = await db.getUserPlan('12345');
// { id: 3, name: 'USA Plan', lcrtype: 0, ini_credit: 0, ... }
```

#### `getAllPlans()`

Get all plans with user counts.

```javascript
const plans = await db.getAllPlans();
// [{ id: 1, name: 'Default', userCount: 150 }, ...]
```

### Rates

#### `getRatesForPlan(planId, page, limit, search?)`

Get calling rates for a plan.

```javascript
const result = await db.getRatesForPlan(3, 1, 10, 'United States');
// { rates: [{ rateinitial: 0.01, prefix: '1', destination: 'United States' }], ... }
```

#### `getUserRates(username, page, limit, search?)`

Get calling rates for a user (based on their plan).

```javascript
const result = await db.getUserRates('12345', 1, 10, 'UK');
```

### Refills / Top-ups

#### `getRefills(username, page, limit)`

Get refill history for a user.

```javascript
const result = await db.getRefills('12345', 1, 10);
// { refills: [{ credit: 10.00, date: '2025-01-15', description: 'Top-up' }], ... }
```

#### `getAllRefills(page, limit, filters?)`

Get all refill records with optional filters.

```javascript
const result = await db.getAllRefills(1, 20, {
    username: '12345',
    dateFrom: '2025-01-01',
    dateTo: '2025-12-31'
});
```

### Trunks

#### `getTrunks()`

Get all VoIP trunks.

```javascript
const trunks = await db.getTrunks();
// [{ id: 1, trunkcode: 'trunk1', host: '10.0.0.1', status: 1, ... }]
```

#### `getTrunkErrors(page, limit)`

Get trunk error logs.

```javascript
const errors = await db.getTrunkErrors(1, 20);
```

### System Stats

#### `getDailyStats(days?)`

Get daily call statistics.

```javascript
const stats = await db.getDailyStats(7);
// [{ day: '2025-01-15', nbcall: 500, sessionbill: 250.00, ... }]
```

#### `getMonthlyStats(months?)`

Get monthly call statistics.

```javascript
const stats = await db.getMonthlyStats(6);
```

#### `getSystemOverview()`

Get a full system overview in one call.

```javascript
const overview = await db.getSystemOverview();
// {
//   users: { totalUsers: 500, activeUsers: 420, totalCredit: 12500 },
//   onlineCalls: 42,
//   today: { calls: 150, revenue: 75.00, minutes: 3600 },
//   totalDids: 200,
//   activeTrunks: 5
// }
```

### Payment Methods

#### `getActivePaymentMethods()`

Get active payment methods.

```javascript
const methods = await db.getActivePaymentMethods();
// [{ id: 1, payment_method: 'PayPal', show_name: 'PayPal', ... }]
```

## Database Tables

| Table | Description |
|-------|-------------|
| `pkg_user` | User accounts |
| `pkg_cdr` | Call detail records |
| `pkg_call_online` | Active calls |
| `pkg_sip` | SIP accounts |
| `pkg_did` | DID numbers |
| `pkg_plan` | Calling plans |
| `pkg_rate` | Call rates |
| `pkg_prefix` | Destination prefixes |
| `pkg_refill` | Credit refills |
| `pkg_trunk` | VoIP trunks |
| `pkg_provider` | Trunk providers |
| `pkg_method_pay` | Payment methods |
| `pkg_cdr_summary_day` | Daily CDR summary |
| `pkg_cdr_summary_month` | Monthly CDR summary |

## License

MIT
