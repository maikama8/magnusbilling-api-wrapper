# MagnusBilling Python Wrapper

A lightweight Python database client for [MagnusBilling](https://www.magnusbilling.org/) VoIP platform. Query users, CDRs, SIP accounts, DIDs, plans, rates, trunks, and more directly from the MagnusBilling MySQL database.

**Author:** [Zarachtech](https://github.com/maikama8)

## Installation

```bash
pip install magnusbilling
```

For remote connections via SSH tunnel:

```bash
pip install magnusbilling[ssh]
```

## Quick Start

```python
from magnusbilling import MagnusDB

with MagnusDB(db_host='127.0.0.1', db_user='mbillingUser', db_password='secret') as db:
    user = db.get_user_by_username('12345')
    print(user['credit'])
```

## Configuration

### Constructor Arguments

```python
db = MagnusDB(
    db_host='127.0.0.1',         # MySQL host
    db_port=3306,                 # MySQL port
    db_user='mbillingUser',       # MySQL user
    db_password='secret',         # MySQL password
    db_name='mbilling',           # Database name
    ssh_host='51.79.68.0',        # SSH server (optional)
    ssh_port=22,                  # SSH port (optional)
    ssh_username='debian',        # SSH user (optional)
    ssh_password='secret',        # SSH password (optional)
    ssh_private_key='/path/key',  # SSH key file (optional)
    default_plan_id=3             # Default plan for new users
)
```

### Environment Variables

If no arguments are passed, the wrapper reads from environment variables:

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

```python
# Uses env vars automatically
with MagnusDB() as db:
    user = db.get_user_by_username('12345')
```

## Connection Modes

### Local (on the MagnusBilling server)

```python
db = MagnusDB(db_host='127.0.0.1', db_port=3306, db_user='root', db_password='secret')
```

### Remote via SSH Tunnel

```python
db = MagnusDB(
    db_user='mbillingUser', db_password='dbpass',
    ssh_host='51.79.68.0', ssh_username='debian', ssh_password='sshpass'
)
```

The SSH tunnel is created automatically. Requires `paramiko` (`pip install magnusbilling[ssh]`).

## API Reference

### Connection

| Method | Description |
|--------|-------------|
| `connect()` | Connect to the database |
| `close()` | Close the connection |
| `query(sql, params)` | Execute a raw SQL query |

Context manager is supported:

```python
with MagnusDB(...) as db:
    # auto-connects and auto-closes
    pass
```

### Users

#### `get_user_by_username(username)`

```python
user = db.get_user_by_username('12345')
# {'id': 1, 'username': '12345', 'credit': 25.50, 'active': 1, ...}
```

#### `get_user_by_id(user_id)`

```python
user = db.get_user_by_id(1)
```

#### `get_user_balance(username)`

```python
balance = db.get_user_balance('12345')
# {'id': 1, 'username': '12345', 'credit': 25.50, 'creditlimit': 0, ...}
```

#### `list_users(page, limit, active, search, id_group)`

```python
# List active users
result = db.list_users(page=1, limit=10, active=1)
# {'users': [...], 'total': 150, 'page': 1, 'total_pages': 15}

# Search by name
result = db.list_users(search='john')

# Filter by group
result = db.list_users(id_group=3)
```

#### `create_user(password, ...)`

Username and calling card PIN are auto-generated.

```python
user = db.create_user(
    password='secret123',
    firstname='John',
    lastname='Doe',
    email='john@example.com',
    id_group=3,        # 1=Admin, 2=Agent, 3=Client
    id_plan=3,
    credit=10.00
)
# {'id': 42, 'username': '57832', 'credit': 10.0, ...}
```

#### `update_user_credit(user_id, amount, description)`

```python
# Add $10
db.update_user_credit(42, 10.00, 'Monthly top-up')

# Deduct $5
db.update_user_credit(42, -5.00, 'Service charge')
```

#### `set_user_active(user_id, active)`

```python
db.set_user_active(42, False)  # Deactivate
db.set_user_active(42, True)   # Activate
```

#### `reset_password(user_id, new_password)`

```python
db.reset_password(42, 'newpassword123')
```

#### `update_user_fields(user_id, **fields)`

```python
db.update_user_fields(42,
    firstname='Jane',
    lastname='Smith',
    email='jane@example.com',
    phone='+1234567890',
    country='US',
    city='New York'
)
```

#### `get_user_stats()`

```python
stats = db.get_user_stats()
# {'total': 500, 'active': 420, 'inactive': 80, 'total_credit': 12500.00}
```

#### `get_users_by_parent(parent_user_id, page, limit)`

```python
result = db.get_users_by_parent(1, page=1, limit=10)
# {'users': [...], 'total': 25, 'page': 1, 'total_pages': 3}
```

#### `is_username_taken(username)`

```python
taken = db.is_username_taken('12345')  # True/False
```

#### `generate_username()`

```python
username = db.generate_username()  # '57832'
```

#### `generate_calling_card_pin()`

```python
pin = db.generate_calling_card_pin()  # 483927
```

### Authentication

#### `verify_password(username, password)`

```python
result = db.verify_password('12345', 'secret')
# {'valid': True, 'user': {'id': 42, 'username': '12345', 'role': 'client', ...}}
# {'valid': False, 'message': 'Invalid password'}
```

#### `get_role_name(id_group)`

```python
MagnusDB.get_role_name(1)  # 'admin'
MagnusDB.get_role_name(2)  # 'agent'
MagnusDB.get_role_name(3)  # 'client'
```

### CDR / Call History

#### `get_call_history(username, page, limit, date_from, date_to, destination)`

```python
history = db.get_call_history('12345', page=1, limit=10,
    date_from='2025-01-01',
    date_to='2025-12-31',
    destination='United States'
)
# {'cdr': [...], 'total': 500, 'page': 1, 'total_pages': 50, 'has_more': True}
```

#### `search_cdr(page, limit, username, calledstation, callerid, date_from, date_to)`

```python
results = db.search_cdr(
    username='12345',
    calledstation='1555',
    date_from='2025-01-01'
)
```

#### `get_cdr_stats()`

```python
stats = db.get_cdr_stats()
# {'total_calls': 50000, 'total_duration': 1200000, 'total_billed': 5000.00,
#  'today_calls': 150, 'today_revenue': 75.00}
```

### Online Calls

#### `get_online_calls(username=None)`

```python
all_calls = db.get_online_calls()
user_calls = db.get_online_calls('12345')
# {'calls': [...], 'total': 5}
```

#### `get_online_calls_for_user(username)`

```python
result = db.get_online_calls_for_user('12345')
```

#### `get_online_calls_count()`

```python
count = db.get_online_calls_count()  # 42
```

### SIP Accounts

#### `get_sip_accounts(username)`

```python
sips = db.get_sip_accounts('12345')
# [{'id': 1, 'name': '12345', 'secret': 'abc123', 'host': 'dynamic', ...}]
```

#### `get_all_sip_accounts(page, limit)`

```python
result = db.get_all_sip_accounts(page=1, limit=20)
# {'sips': [...], 'total': 500, 'page': 1, 'total_pages': 25}
```

#### `update_caller_id(sip_id, caller_id)`

```python
db.update_caller_id(1, '+15551234567')
```

#### `create_sip_account(user_id, sip_name, sip_secret)`

```python
sip = db.create_sip_account(42, '57832', 'randomsecret')
# {'id': 100, 'name': '57832', 'secret': 'randomsecret'}
```

### DIDs

#### `get_user_dids(username)`

```python
dids = db.get_user_dids('12345')
```

#### `get_available_dids(page, limit, country)`

```python
result = db.get_available_dids(page=1, limit=10, country='US')
# {'dids': [...], 'total': 100, 'page': 1, 'total_pages': 10, 'has_more': True}
```

#### `get_all_dids(page, limit)`

```python
result = db.get_all_dids(page=1, limit=20)
```

### Plans

#### `get_user_plan(username)`

```python
plan = db.get_user_plan('12345')
# {'id': 3, 'name': 'USA Plan', 'lcrtype': 0, ...}
```

#### `get_all_plans()`

```python
plans = db.get_all_plans()
# [{'id': 1, 'name': 'Default', 'user_count': 150}, ...]
```

### Rates

#### `get_rates_for_plan(plan_id, page, limit, search)`

```python
result = db.get_rates_for_plan(3, page=1, limit=10, search='United States')
# {'rates': [{'rateinitial': 0.01, 'prefix': '1', 'destination': 'United States'}], ...}
```

#### `get_user_rates(username, page, limit, search)`

```python
result = db.get_user_rates('12345', page=1, limit=10, search='UK')
```

### Refills / Top-ups

#### `get_refills(username, page, limit)`

```python
result = db.get_refills('12345', page=1, limit=10)
# {'refills': [{'credit': 10.00, 'date': ..., 'description': 'Top-up'}], ...}
```

#### `get_all_refills(page, limit, username, date_from, date_to)`

```python
result = db.get_all_refills(page=1, limit=20,
    username='12345',
    date_from='2025-01-01'
)
```

### Trunks

#### `get_trunks()`

```python
trunks = db.get_trunks()
# [{'id': 1, 'trunkcode': 'trunk1', 'host': '10.0.0.1', 'status': 1, ...}]
```

#### `get_trunk_errors(page, limit)`

```python
errors = db.get_trunk_errors(page=1, limit=20)
```

### System Stats

#### `get_daily_stats(days)`

```python
stats = db.get_daily_stats(7)
# [{'day': '2025-01-15', 'nbcall': 500, 'sessionbill': 250.00, ...}]
```

#### `get_monthly_stats(months)`

```python
stats = db.get_monthly_stats(6)
```

#### `get_system_overview()`

```python
overview = db.get_system_overview()
# {
#   'users': {'total_users': 500, 'active_users': 420, 'total_credit': 12500},
#   'online_calls': 42,
#   'today': {'calls': 150, 'revenue': 75.00, 'minutes': 3600},
#   'total_dids': 200,
#   'active_trunks': 5
# }
```

### Payment Methods

#### `get_active_payment_methods()`

```python
methods = db.get_active_payment_methods()
# [{'id': 1, 'payment_method': 'PayPal', 'show_name': 'PayPal', ...}]
```

## Error Handling

```python
from magnusbilling import MagnusDB, MagnusDBError, ConnectionError, SSHTunnelError

try:
    with MagnusDB(db_host='127.0.0.1', db_user='root', db_password='wrong') as db:
        db.get_user_stats()
except ConnectionError as e:
    print(f"Connection failed: {e}")
except SSHTunnelError as e:
    print(f"SSH tunnel failed: {e}")
except MagnusDBError as e:
    print(f"Database error: {e}")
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
