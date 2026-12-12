import React from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { RNCWebViewWrapper } from '../../shared/components/RNCWebViewWrapper';

export default function App() {
  // Points by default to driver dashboard, or passenger portal depending on configuration
  const targetUrl = 'https://onewaytaxibihar.com/driver.html';

  return (
    <SafeAreaView style={styles.safeArea}>
      <RNCWebViewWrapper
        initialUrl={targetUrl}
        role="driver"
        authTokenKey="otb_driver_token"
        enableBackgroundGps={true}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#070B13',
  },
});
