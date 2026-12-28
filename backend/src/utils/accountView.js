const ACCOUNT_FIELDS = [
    'id', 'name', 'email', 'phoneNumber', 'avatarUrl', 'bio', 'city', 'languages',
    'interests', 'emergencyContact', 'drivingYears', 'travelStyle', 'role',
    'referralCode', 'referredById', 'totpEnabled', 'isBanned', 'createdAt', 'updatedAt',
];

export function accountView(user) {
    return Object.fromEntries(ACCOUNT_FIELDS.filter(key => Object.hasOwn(user, key)).map(key => [key, user[key]]));
}
