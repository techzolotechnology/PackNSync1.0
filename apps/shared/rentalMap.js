// Approximate city centres from GeoNames (CC BY 4.0).
export const rentalCities = [
  { name: 'Gurugram', region: 'Haryana', lat: 28.4601, lng: 77.02635, aliases: ['Gurgaon'] },
  { name: 'Delhi', region: 'Delhi', lat: 28.62137, lng: 77.2148, aliases: ['New Delhi'] },
  { name: 'Jaipur', region: 'Rajasthan', lat: 26.91962, lng: 75.78781 },
  { name: 'Chandigarh', region: 'Chandigarh', lat: 30.73629, lng: 76.7884 },
  { name: 'Bengaluru', region: 'Karnataka', lat: 12.97194, lng: 77.59369, aliases: ['Bangalore'] },
  { name: 'Mumbai', region: 'Maharashtra', lat: 19.07283, lng: 72.88261, aliases: ['Bombay'] },
  { name: 'Faridabad', region: 'Haryana', lat: 28.41124, lng: 77.31316 },
  { name: 'Panipat', region: 'Haryana', lat: 29.38747, lng: 76.96825 },
  { name: 'Pune', region: 'Maharashtra', lat: 18.51957, lng: 73.85535 },
  { name: 'Shimla', region: 'Himachal Pradesh', lat: 31.10442, lng: 77.16662 },
  { name: 'Rishikesh', region: 'Uttarakhand', lat: 30.10778, lng: 78.29255 },
];

export function vehicleMapUrl(site, city, startDate, endDate) {
  const input = { city: city.name, alias: city.aliases?.[0] || '', lat: city.lat, lng: city.lng, startDate, endDate };
  const params = Object.entries(input).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${site}/nearby-vehicles.html?${params}`;
}
