import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { rentalCities, vehicleMapUrl } from '../../../shared/rentalMap';
import CityMapView from '../../../mobile/src/components/CityMapView';
import { SITE_URL } from '../config';
import { dateKey } from '../model';
import { Body, Button, c, Card, Chips, PageIntro, Title } from '../ui';

const cityOptions = rentalCities.map(({ name }) => ({ key: name, label: name }));

export default function FleetMapScreen({ layout, onBack }) {
  const [city, setCity] = useState(rentalCities[0]);
  const [failed, setFailed] = useState(false);
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const height = Math.min(layout.tablet ? 500 : 400, Math.max(260, Math.round(layout.height * 0.5)));

  const chooseCity = (name) => {
    setCity(rentalCities.find((entry) => entry.name === name));
    setFailed(false);
  };

  return <View>
    <Button secondary icon="arrow-back" onPress={onBack} style={styles.back}>Back to fleet</Button>
    <PageIntro icon="3d-map" title="Nearby vehicles" description="Preview the public rental map and see the photos, descriptions and daily rates customers see." layout={layout} />
    <Card>
      <Title style={styles.city}>{city.name}</Title>
      <Body style={styles.region}>{city.region}, India</Body>
      <Chips options={cityOptions} selected={city.name} onChange={chooseCity} />
      <View style={[styles.mapFrame, { height }]}>
        {failed ? <View style={styles.fallback}>
          <Body>Couldn’t load the rental map.</Body>
          <Button secondary icon="refresh" onPress={() => setFailed(false)}>Retry map</Button>
        </View> : <CityMapView
          key={city.name}
          title={`Nearby vehicles in ${city.name}`}
          url={vehicleMapUrl(SITE_URL, city, dateKey(now), dateKey(tomorrow))}
          onError={() => setFailed(true)}
        />}
      </View>
    </Card>
  </View>;
}

const styles = StyleSheet.create({
  back: { alignSelf: 'flex-start', marginBottom: 16 },
  city: { fontSize: 20 },
  region: { marginBottom: 10 },
  mapFrame: { overflow: 'hidden', borderWidth: 1, borderColor: c.line, borderRadius: 15, backgroundColor: c.pale },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 12 },
});
