import React from 'react';
import { Image } from 'react-native';

const images = {
  '3d-home': require('../../assets/icons-3d/home.png'),
  '3d-trips': require('../../assets/icons-3d/trips.png'),
  '3d-car': require('../../assets/icons-3d/car.png'),
  '3d-bookings': require('../../assets/icons-3d/bookings.png'),
  '3d-wallet': require('../../assets/icons-3d/wallet.png'),
  '3d-bike': require('../../assets/icons-3d/bike.png'),
  '3d-scooter': require('../../assets/icons-3d/scooter.png'),
  '3d-helicopter': require('../../assets/icons-3d/helicopter.png'),
  '3d-identity': require('../../assets/icons-3d/identity.png'),
  '3d-gift': require('../../assets/icons-3d/gift.png'),
  '3d-premium': require('../../assets/icons-3d/premium.png'),
  '3d-inspection': require('../../assets/icons-3d/inspection.png'),
  '3d-map': require('../../assets/icons-3d/map.png'),
};

export const hasIconArt = (name) => Object.hasOwn(images, name);

export function IconArt({ name, size, style }) {
  return <Image source={images[name]} style={[{ width: size, height: size }, style]} resizeMode="contain" accessible={false} importantForAccessibility="no" />;
}

const vehicleIcons = { BIKE: '3d-bike', SCOOTER: '3d-scooter', HELICOPTER: '3d-helicopter' };

export const vehicleArt = (type) => vehicleIcons[String(type ?? '').toUpperCase()] || '3d-car';
