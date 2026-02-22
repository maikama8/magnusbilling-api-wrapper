from magnusbilling import MagnusDB

# Connect to local MagnusBilling database
db = MagnusDB(
    db_host='127.0.0.1',
    db_port=3306,
    db_user='mbillingUser',
    db_password='your_password',
    db_name='mbilling'
)
db.connect()

# Get a user
user = db.get_user_by_username('12345')
print(f"User: {user}")

# List users with pagination
result = db.list_users(page=1, limit=10, active=1)
print(f"Found {result['total']} active users")

# Get user balance
balance = db.get_user_balance('12345')
print(f"Balance: ${balance['credit']}")

# Get call history
history = db.get_call_history('12345', page=1, limit=5)
print(f"{history['total']} total calls")

# Get SIP accounts
sips = db.get_sip_accounts('12345')
print(f"SIP accounts: {sips}")

# Get system overview
overview = db.get_system_overview()
print(f"System: {overview}")

db.close()


# Using context manager (recommended)
with MagnusDB(db_host='127.0.0.1', db_user='mbillingUser', db_password='your_password') as db:
    stats = db.get_user_stats()
    print(f"Total users: {stats['total']}")
