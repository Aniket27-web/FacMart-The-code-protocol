import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatInr, type FacMartApiClient, type PartFinderResult } from '@facmart/shared';
import { resolveAssetUrl } from '../lib/api.ts';

interface PartFinderScreenProps {
  api: FacMartApiClient;
}

export function PartFinderScreen({ api }: PartFinderScreenProps) {
  const [machineModel, setMachineModel] = useState('');
  const [oemCode, setOemCode] = useState('');
  const [keyword, setKeyword] = useState('');
  const [results, setResults] = useState<PartFinderResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    setError(null);
    try {
      const res = await api.partFinder({
        machineModel: machineModel || undefined,
        oemCode: oemCode || undefined,
        keyword: keyword || undefined,
      });
      setResults(res.items);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.heading}>Part Finder (Fuzzy Match)</Text>
      <TextInput
        style={styles.input}
        placeholder="Machine model (e.g. Ace Micromatic VMC-850)"
        value={machineModel}
        onChangeText={setMachineModel}
      />
      <TextInput
        style={styles.input}
        placeholder="OEM / Part Code (e.g. 6205 2rs, E2BM12)"
        value={oemCode}
        onChangeText={setOemCode}
      />
      <TextInput
        style={styles.input}
        placeholder="Dimensions / Specs (e.g. 25x52x15, 24V DC)"
        value={keyword}
        onChangeText={setKeyword}
      />
      <Pressable style={styles.btn} onPress={search}>
        <Text style={styles.btnText}>Find Matching Spares</Text>
      </Pressable>

      {error && <Text style={styles.err}>{error}</Text>}

      {results.map((r) => (
        <View key={r.product.id} style={styles.card}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Image
              source={{ uri: resolveAssetUrl(r.product.imageUrl) }}
              style={styles.thumb}
              resizeMode="contain"
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.score}>Match Score: {r.matchScore}</Text>
              <Text style={styles.title}>{r.product.name}</Text>
              <Text style={styles.muted}>
                SKU: {r.product.sku} • OEM: {r.product.oemCode ?? 'N/A'}
              </Text>
              <Text style={styles.price}>
                {r.lowestPricePaise ? formatInr(r.lowestPricePaise) : 'Check catalog'} ({r.offerCount} offers)
              </Text>
            </View>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 12 },
  heading: { fontSize: 17, fontWeight: '700', marginBottom: 10, color: '#0f172a' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 10,
    marginBottom: 8,
  },
  btn: {
    backgroundColor: '#ea580c',
    padding: 11,
    borderRadius: 4,
    alignItems: 'center',
    marginBottom: 12,
  },
  btnText: { color: '#fff', fontWeight: '600' },
  err: { color: '#991b1b', marginBottom: 8 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  thumb: {
    width: 78,
    height: 62,
    backgroundColor: '#f8fafc',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  score: { color: '#166534', fontWeight: '700', fontSize: 11 },
  title: { fontWeight: '700', fontSize: 13, marginVertical: 2 },
  muted: { fontSize: 12, color: '#475569' },
  price: { fontWeight: '700', marginTop: 4 },
});
