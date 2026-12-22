// Keep registration data and legacy RC URLs out of public vehicle responses.
export const publicVehicleSelect = {
    id: true,
    make: true,
    model: true,
    year: true,
    type: true,
    seats: true,
    fuelType: true,
    transmission: true,
    images: true,
    isVerified: true,
};
