const bengaluru = ['Bengaluru', 'Bangalore'];
const gurugram = ['Gurugram', 'Gurgaon'];
const haryana = [
    'Haryana', ...gurugram, 'Faridabad', 'Panchkula', 'Ambala', 'Kurukshetra', 'Kaithal',
    'Karnal', 'Panipat', 'Sonipat', 'Sonepat', 'Rohtak', 'Jhajjar', 'Bahadurgarh', 'Jind',
    'Safidon', 'Gohana', 'Hisar', 'Hissar', 'Hansi', 'Fatehabad', 'Sirsa', 'Bhiwani',
    'Charkhi Dadri', 'Mahendragarh', 'Narnaul', 'Rewari', 'Palwal', 'Nuh', 'Mewat', 'Yamunanagar',
    'Yamuna Nagar', 'Jagadhri', 'Manesar', 'Sohna', 'Pinjore',
];

const aliases = [bengaluru, gurugram, ['Sonipat', 'Sonepat'], ['Hisar', 'Hissar'], ['Yamunanagar', 'Yamuna Nagar']];
const normalize = (value) => value.trim().toLowerCase();
const components = (location) => location.split(',').map(normalize).filter(Boolean);
const countries = new Set(['in', 'india', 'ind']);

export function rentalSearchTerms(location) {
    const [first, ...rest] = components(location);
    if (!first || rest.some((part) => !countries.has(part) && !['haryana', 'karnataka', 'delhi ncr'].includes(part))) return null;
    if (first === 'haryana') return haryana;
    return aliases.find((group) => group.some((name) => normalize(name) === first)) || null;
}

export function broaderRentalRegion(location) {
    const parts = components(location);
    if (parts[0] === 'haryana') return null;
    return parts.some((part) => haryana.some((name) => normalize(name) === part)) ? 'Haryana' : null;
}
