export const publicVehicleSelect = {
    id: true, make: true, model: true, year: true, type: true, seats: true,
    fuelType: true, transmission: true, images: true, isVerified: true,
};

export function publicVehicleView(vehicle) {
    if (!vehicle) return vehicle;
    return Object.fromEntries(Object.keys(publicVehicleSelect).filter(key => Object.hasOwn(vehicle,key)).map(key => [key,vehicle[key]]));
}

export function publicListingView(listing) {
    if (!listing) return listing;
    return { ...listing, vehicle: publicVehicleView(listing.vehicle) };
}

export function renterBookingView(booking) {
    if (!booking?.listing) return booking;
    return { ...booking, listing: publicListingView(booking.listing) };
}
