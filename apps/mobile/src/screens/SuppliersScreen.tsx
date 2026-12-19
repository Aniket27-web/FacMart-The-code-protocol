import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { FacMartApiClient, SellerProfile } from '@facmart/shared';

interface SuppliersScreenProps {
  api: FacMartApiClient;
  city: { name: string; lat: number; lng: number };
}

export function SuppliersScreen({ api, city }: SuppliersScreenProps) {
  const [suppliers, setSuppliers] = useState<
    Array<SellerProfile & { distanceKm: number; activeListingCount: number }>
  >([]);

  useEffect(() => {
    api
      .discoverSuppliers({ lat: city.lat, lng: city.lng, radiusKm: 60 })
      .then((res) => setSuppliers(res.items))
      .catch(() => {});
  }, [api, city]);

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.heading}>Nearby Verified Suppliers ({city.name})</Text>
      {suppliers.map((s) => (
        <View key={s.id} style={styles.card}>
          <Text style={styles.dist}>{s.distanceKm} km away • ★ {s.rating.toFixed(1)}</Text>
          <Text style={styles.title}>{s.businessName}</Text>
          <Text style={styles.muted}>
            {s.sellerType === 'repair_shop'
              ? 'Repair Shop'
              : s.sellerType === 'factory_store'
              ? 'Factory Surplus Store'
              : s.sellerType === 'local_shop'
              ? 'Local Dealer'
              : 'Industrial Supplier'}{' '}
            • {s.city}
          </Text>
          <Text style={styles.muted}>
            {s.address} • {s.activeListingCount} active parts
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 12 },
  heading: { fontSize: 18, fontWeight: '800', marginBottom: 10 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  dist: { color: '#15803d', fontWeight: '700', fontSize: 12 },
  title: { fontSize: 15, fontWeight: '700', marginVertical: 2 },
  muted: { fontSize: 12, color: '#475569' },
});
