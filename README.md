# MagnusBilling API Wrapper

Database wrappers for [MagnusBilling](https://www.magnusbilling.org/) VoIP platform. Available in **Node.js** and **Python**.

Both wrappers connect directly to the MagnusBilling MySQL database — locally or remotely via SSH tunnel — and provide a clean API for managing users, CDRs, SIP accounts, DIDs, plans, rates, trunks, and more.

## Wrappers

| Wrapper | Language | Directory | Docs |
|---------|----------|-----------|------|
| **magnusbilling-node** | Node.js | [`node/`](node/) | [README](node/README.md) |
| **magnusbilling-python** | Python | [`python/`](python/) | [README](python/README.md) |

## Quick Start

### Node.js

```bash
cd node
npm install
```

```javascript
const { MagnusDB } = require('./');

const db = new MagnusDB({
    db: { host: '127.0.0.1', user: 'mbillingUser', password: 'secret' }
});

await db.connect();
const user = await db.getUserByUsername('12345');
console.log(user.credit);
await db.close();
```

### Python

```bash
cd python
pip install PyMySQL
```

```python
from magnusbilling import MagnusDB

with MagnusDB(db_host='127.0.0.1', db_user='mbillingUser', db_password='secret') as db:
    user = db.get_user_by_username('12345')
    print(user['credit'])
```

## Features

Both wrappers support the same 44 methods across 13 categories:

- **Users** — Get, list, create, update credit, activate/deactivate, reset password, edit profile
- **Authentication** — Verify password (SHA1), role-based access (admin/agent/client)
- **CDR** — Call history with filters, search across users, aggregate stats
- **Online Calls** — Monitor active calls, filter by user, get count
- **SIP Accounts** — List, create, update caller ID
- **DIDs** — User DIDs, available DIDs, browse all
- **Plans** — User plan, list all plans with user counts
- **Rates** — Calling rates by plan or user, search by destination
- **Refills** — Top-up history per user or system-wide
- **Trunks** — Trunk list, trunk errors
- **System Stats** — Daily/monthly stats, full system overview
- **Payment Methods** — Active payment methods

## Connection Modes

### Local (on the MagnusBilling server)

Connect directly to MySQL — no SSH needed:

```
db_host=127.0.0.1  db_port=3306
```

### Remote via SSH Tunnel

Connect from anywhere through an automatic SSH tunnel:

```
ssh_host=your-server  ssh_username=user  ssh_password=pass
```

The tunnel is created and managed automatically by the wrapper.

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

## Author

**Zarachtech** — [GitHub](https://github.com/maikama8)

## License

MIT
