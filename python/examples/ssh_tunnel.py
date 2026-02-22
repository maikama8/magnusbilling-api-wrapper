from magnusbilling import MagnusDB

# Connect to remote MagnusBilling via SSH tunnel
# Requires: pip install magnusbilling[ssh]

with MagnusDB(
    db_user='mbillingUser',
    db_password='your_db_password',
    ssh_host='51.79.68.0',
    ssh_username='debian',
    ssh_password='your_ssh_password'
) as db:
    # All methods work the same whether local or SSH
    stats = db.get_user_stats()
    print(f"Total users: {stats['total']}, Active: {stats['active']}")

    online = db.get_online_calls_count()
    print(f"Online calls: {online}")

    # Create a new user
    user = db.create_user(
        password='secret123',
        firstname='John',
        lastname='Doe',
        id_plan=3,
        credit=10.00
    )
    print(f"Created user: {user['username']}")
