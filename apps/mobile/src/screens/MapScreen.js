import React, { useState } from 'react';
import { Keyboard, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import CityMapView from '../components/CityMapView';
import { WEBSITE_URL } from '../backendConfig';
import { AppButton, Chip, Field, Icon, ListRow, Notice, PageIntro, ResponsiveGrid, Surface, ToggleRow } from '../components/ui';
import { colors } from '../theme';
import { today, tomorrow } from '../utils/dates';

// Approximate city centres. Coordinates: https://www.geonames.org/ (CC BY 4.0).
const cities = [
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

const directionsUrl = (city) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([city.name, city.region, 'India'].join(', '))}`;
const searchUrl = (query) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
const mapUrl = ({ lat, lng }) => {
  const bounds = [lng - 0.09, lat - 0.055, lng + 0.09, lat + 0.055].map((value) => value.toFixed(5));
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bounds.join('%2C')}&layer=mapnik&marker=${lat}%2C${lng}`;
};
const vehicleMapUrl = (city) => {
  const input = { city: city.name, alias: city.aliases?.[0] || '', lat: city.lat, lng: city.lng, startDate: today, endDate: tomorrow };
  const params = Object.entries(input).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${WEBSITE_URL}/nearby-vehicles.html?${params}`;
};

export default function MapScreen({ layout, onChoosePickup }) {
  const [city, setCity] = useState(cities[0]);
  const [query, setQuery] = useState('');
  const [mapFailed, setMapFailed] = useState(false);
  const [showVehicles, setShowVehicles] = useState(false);
  const [error, setError] = useState('');
  const term = query.trim().toLowerCase();
  const matches = term ? cities.filter(({ name, region, aliases = [] }) => (
    [name, region, ...aliases].some((value) => value.toLowerCase().includes(term))
  )).slice(0, 6) : [];
  const height = Math.min(layout.tablet ? 420 : 310, Math.max(240, Math.round(layout.height * 0.42)));
  const actionColumns = layout.compact || layout.largeText ? 1 : 2;

  const choose = (next) => {
    setError('');
    if (city !== next) setMapFailed(false);
    setCity(next);
    setQuery('');
    Keyboard.dismiss();
  };

  const openLink = (url) => {
    setError('');
    Linking.openURL(url).catch(() => setError('Could not open the link. Try again.'));
  };

  return (
    <View>
      <PageIntro eyebrow="DESTINATIONS" icon="3d-map" title="Explore the map" description="Find a destination, get directions, or choose a rental pickup city." layout={layout} />
      <Surface style={styles.search}>
        <Field label="FIND A CITY" icon="search-outline" containerStyle={styles.searchField} value={query} onChangeText={setQuery} maxLength={100} placeholder="Try Gurugram, Delhi or Jaipur" returnKeyType="search" onSubmitEditing={() => { if (matches.length === 1) choose(matches[0]); }} />
        {matches.map((match, i) => <ListRow key={match.name} icon="3d-map" title={match.name} subtitle={match.region} onPress={() => choose(match)} last={i === matches.length - 1} />)}
        {!!term && matches.length === 0 && (
          <View style={styles.unlisted}>
            <Text style={styles.muted}>This place isn’t in the app’s city list.</Text>
            <AppButton variant="soft" icon="search-outline" onPress={() => openLink(searchUrl(query.trim()))}>Search in Google Maps</AppButton>
          </View>
        )}
      </Surface>

      <Notice tone="error">{error}</Notice>
      <Surface style={styles.mapCard}>
        <View style={styles.mapTitle}>
          <Icon name="3d-map" size={34} />
          <View style={styles.place}>
            <Text style={styles.city} accessibilityLiveRegion="polite">{city.name}</Text>
            <Text style={styles.muted}>{city.region}, India</Text>
          </View>
        </View>
        <ToggleRow icon="3d-car" title="Nearby vehicles" subtitle="Show rental listings around this city for today’s pickup." value={showVehicles} onValueChange={(value) => {
          setMapFailed(false);
          setShowVehicles(value);
        }} />
        <View style={[styles.mapFrame, { height }]}>
          {mapFailed ? <View style={styles.fallback}>
            <Text style={styles.city}>Map unavailable</Text>
            <Text style={styles.muted}>Check your connection and try again.</Text>
            <AppButton compact variant="soft" icon="refresh" onPress={() => setMapFailed(false)}>Retry map</AppButton>
          </View> : <CityMapView
            key={`${city.name}-${showVehicles}`}
            url={showVehicles ? vehicleMapUrl(city) : mapUrl(city)}
            title={showVehicles ? `Nearby vehicles in ${city.name}` : `Map of ${city.name}`}
            onError={() => setMapFailed(true)}
          />}
        </View>
        {showVehicles ? <Text style={styles.approximate}>Tap a vehicle pin to see its daily rate and pickup area.</Text> : <View style={styles.sources}>
          <Pressable accessibilityRole="link" hitSlop={4} onPress={() => openLink('https://www.openstreetmap.org/copyright')}><Text style={styles.link}>© OpenStreetMap contributors</Text></Pressable>
          <Pressable accessibilityRole="link" hitSlop={4} onPress={() => openLink('https://www.geonames.org/')}><Text style={styles.link}>City data: GeoNames</Text></Pressable>
        </View>}
        <ResponsiveGrid columns={actionColumns} gap={8}>
          <AppButton icon="navigate-outline" onPress={() => openLink(directionsUrl(city))}>Directions</AppButton>
          <AppButton variant="soft" icon="3d-car" onPress={() => onChoosePickup(city.name)}>Set pickup</AppButton>
        </ResponsiveGrid>
      </Surface>

      <Surface>
        <Text style={styles.city}>Popular destinations</Text>
        <View style={styles.chips}>{cities.slice(0, 6).map((item) => <Chip key={item.name} label={item.name} active={item === city} onPress={() => choose(item)} />)}</View>
      </Surface>
    </View>
  );
}

const styles = StyleSheet.create({
  search: { marginBottom: 12 },
  searchField: { marginBottom: 0 },
  unlisted: { gap: 8, marginTop: 10 },
  mapCard: { marginBottom: 14 },
  mapTitle: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  place: { flex: 1, minWidth: 0 },
  city: { color: colors.navy, fontSize: 18, fontWeight: '900' },
  muted: { color: colors.muted, lineHeight: 20 },
  mapFrame: { overflow: 'hidden', borderWidth: 1, borderColor: colors.blueBorder, borderRadius: 15, backgroundColor: colors.bluePale },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
  sources: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginVertical: 8 },
  approximate: { color: colors.muted, fontSize: 12, marginVertical: 8 },
  link: { color: colors.blueDark, fontSize: 12, textDecorationLine: 'underline' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
});
