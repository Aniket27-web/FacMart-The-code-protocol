import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

interface MobileErrorBoundaryProps {
  children: ReactNode;
}

interface MobileErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
}

export class MobileErrorBoundary extends Component<
  MobileErrorBoundaryProps,
  MobileErrorBoundaryState
> {
  state: MobileErrorBoundaryState = { error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<MobileErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FacMart Mobile ErrorBoundary]', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.container}>
        <Text style={styles.title}>Application Error</Text>
        <View style={styles.alertBox}>
          <Text style={styles.errName}>
            {error.name}: {error.message}
          </Text>
        </View>
        {(error.stack || componentStack) && (
          <View style={styles.stackBox}>
            <Text style={styles.stackText}>{error.stack || componentStack}</Text>
          </View>
        )}
        <Pressable
          style={styles.btn}
          onPress={() => this.setState({ error: null, componentStack: null })}
        >
          <Text style={styles.btnText}>Retry App</Text>
        </Pressable>
      </ScrollView>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  container: { padding: 18 },
  title: { fontSize: 18, fontWeight: '700', color: '#991b1c', marginBottom: 10 },
  alertBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 4,
    padding: 12,
    marginBottom: 12,
  },
  errName: { color: '#991b1b', fontWeight: '700' },
  stackBox: {
    backgroundColor: '#0f172a',
    borderRadius: 4,
    padding: 12,
    marginBottom: 14,
  },
  stackText: { color: '#f8fafc', fontSize: 11 },
  btn: {
    backgroundColor: '#ea580c',
    padding: 12,
    borderRadius: 4,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '700' },
});
