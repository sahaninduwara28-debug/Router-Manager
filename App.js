import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Pressable, SafeAreaView, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebView } from 'react-native-webview';

const DEFAULT_URL = 'http://192.168.8.1';
const STORAGE_KEY = 'routerManager.routerAddress';
const C = {
  bg: '#08111F', card: '#111E30', panel: '#17283D', blue: '#3987F6',
  text: '#F4F7FC', muted: '#A0AEC0', border: '#25374D',
  green: '#39C995', red: '#FF7474'
};

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) return true;

  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d+$/.test(part))) return false;
  const [a, b, c, d] = parts.map(Number);
  if ([a, b, c, d].some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  return a === 10 || a === 127 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254);
}

function normalizeRouterUrl(value) {
  try {
    let input = String(value || '').trim();
    if (!input) return null;
    if (!/^https?:\/\//i.test(input)) input = 'http://' + input;

    const parsed = new URL(input);
    if (!['http:', 'https:'].includes(parsed.protocol) ||
        !isPrivateOrLocalHost(parsed.hostname) ||
        parsed.username || parsed.password) return null;

    parsed.hash = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

function PrimaryButton({ title, onPress }) {
  return (
    <Pressable accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, pressed && { opacity: 0.82 }]}>
      <Text style={styles.primaryButtonText}>{title}</Text>
    </Pressable>
  );
}

export default function App() {
  const [screen, setScreen] = useState('home');
  const [routerUrl, setRouterUrl] = useState(DEFAULT_URL);
  const [draftUrl, setDraftUrl] = useState(DEFAULT_URL);
  const [formError, setFormError] = useState('');
  const [pageError, setPageError] = useState('');
  const [pageLoading, setPageLoading] = useState(false);
  const [pageTitle, setPageTitle] = useState('Router Admin');
  const [browserKey, setBrowserKey] = useState(0);
  const webViewRef = useRef(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY).then(saved => {
      const valid = saved ? normalizeRouterUrl(saved) : null;
      if (active && valid) {
        setRouterUrl(valid);
        setDraftUrl(valid);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'browser') {
        if (webViewRef.current && webViewRef.current.canGoBack()) {
          webViewRef.current.goBack();
        } else {
          setScreen('home');
        }
        return true;
      }
      if (screen === 'settings') {
        setScreen('home');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [screen]);

  function openRouter() {
    setPageError('');
    setPageLoading(true);
    setPageTitle('Router Admin');
    setBrowserKey(value => value + 1);
    setScreen('browser');
  }

  async function saveRouterAddress() {
    const valid = normalizeRouterUrl(draftUrl);
    if (!valid) {
      setFormError('Enter a private router address, such as 192.168.8.1.');
      return;
    }
    try {
      await AsyncStorage.setItem(STORAGE_KEY, valid);
      setRouterUrl(valid);
      setDraftUrl(valid);
      setFormError('');
      setScreen('home');
    } catch {
      setFormError('Could not save this router address on this device.');
    }
  }

  function refreshRouterPage() {
    setPageError('');
    setPageLoading(true);
    if (webViewRef.current) {
      webViewRef.current.reload();
    } else {
      setBrowserKey(value => value + 1);
    }
  }

  function allowNavigation(request) {
    if (request.url === 'about:blank') return true;
    try {
      const target = new URL(request.url);
      return ['http:', 'https:'].includes(target.protocol) &&
        isPrivateOrLocalHost(target.hostname);
    } catch {
      return false;
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar backgroundColor={C.bg} barStyle="light-content" />

      {screen === 'home' && (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.topBar}>
            <View style={styles.logo}><Text style={styles.logoGlyph}>⌁</Text></View>
            <View style={styles.brandBlock}>
              <Text style={styles.brandName}>ROUTER MANAGER</Text>
              <Text style={styles.brandSubtitle}>LOCAL NETWORK CONTROL</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Settings"
              style={styles.settingsButton}
              onPress={() => {
                setDraftUrl(routerUrl);
                setFormError('');
                setScreen('settings');
              }}>
              <Text style={styles.settingsGlyph}>⚙</Text>
            </Pressable>
          </View>

          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>YOUR ROUTER</Text>
            <Text style={styles.heroTitle}>Welcome back.</Text>
            <Text style={styles.heroDescription}>
              Access your router administration page from your local Wi-Fi network.
            </Text>
            <View style={styles.addressCard}>
              <Text style={styles.smallLabel}>SAVED ROUTER ADDRESS</Text>
              <Text selectable style={styles.addressText}>{routerUrl}</Text>
            </View>
            <PrimaryButton title="Open Router Admin  →" onPress={openRouter} />
          </View>

          <Text style={styles.sectionTitle}>Quick access</Text>
          <Pressable style={styles.actionCard} onPress={openRouter}>
            <Text style={styles.actionIcon}>🌐</Text>
            <View style={styles.actionCopy}>
              <Text style={styles.actionTitle}>Router Login</Text>
              <Text style={styles.actionDescription}>Open the router sign-in page</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>

          <Pressable style={styles.actionCard}
            onPress={() => {
              setDraftUrl(routerUrl);
              setFormError('');
              setScreen('settings');
            }}>
            <Text style={styles.actionIcon}>⚙️</Text>
            <View style={styles.actionCopy}>
              <Text style={styles.actionTitle}>Connection Settings</Text>
              <Text style={styles.actionDescription}>Change your router IP address</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Before connecting</Text>
            <Text style={styles.infoText}>1. Connect your phone to your own router's Wi-Fi.</Text>
            <Text style={styles.infoText}>2. Make sure the router is switched on.</Text>
            <Text style={styles.infoText}>3. Sign in with your router administrator credentials.</Text>
          </View>
          <Text style={styles.footer}>ROUTER MANAGER • VERSION 1.0.0</Text>
        </ScrollView>
      )}

      {screen === 'settings' && (
        <ScrollView contentContainerStyle={styles.content}>
          <Pressable style={styles.backButton} onPress={() => setScreen('home')}>
            <Text style={styles.backText}>‹  BACK</Text>
          </Pressable>
          <Text style={styles.pageHeading}>Settings</Text>
          <Text style={styles.pageDescription}>Configure your router's local address.</Text>

          <View style={styles.infoCard}>
            <Text style={styles.smallLabel}>ROUTER ADDRESS</Text>
            <TextInput accessibilityLabel="Router address" value={draftUrl}
              onChangeText={setDraftUrl} style={styles.input}
              placeholder="192.168.8.1" placeholderTextColor={C.muted}
              autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            {!!formError && <Text style={styles.errorText}>{formError}</Text>}
            <PrimaryButton title="Save Router Address" onPress={saveRouterAddress} />
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Privacy and security</Text>
            <Text style={styles.infoText}>The router address is saved locally on this device.</Text>
            <Text style={styles.infoText}>The app does not collect or send your router password to a third party.</Text>
            <Text style={styles.infoText}>Only private or local network addresses are accepted by the in-app browser.</Text>
          </View>
        </ScrollView>
      )}

      {screen === 'browser' && (
        <View style={styles.browserContainer}>
          <View style={styles.browserHeader}>
            <Pressable style={styles.browserBack} onPress={() => setScreen('home')}>
              <Text style={styles.browserBackText}>‹</Text>
            </Pressable>
            <View style={styles.browserTitleBlock}>
              <Text numberOfLines={1} style={styles.browserTitle}>{pageTitle}</Text>
              <Text numberOfLines={1} style={styles.browserAddress}>{routerUrl}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Refresh router page"
              style={styles.refreshButton} onPress={refreshRouterPage}>
              <Text style={styles.refreshText}>↻</Text>
            </Pressable>
          </View>

          {!!pageError ? (
            <View style={styles.errorScreen}>
              <Text style={styles.errorHeading}>Router unavailable</Text>
              <Text style={styles.errorDescription}>{pageError}</Text>
              <Text style={styles.errorDescription}>
                Check that your phone is connected to this router's Wi-Fi network.
              </Text>
              <PrimaryButton title="Try Again" onPress={refreshRouterPage} />
            </View>
          ) : (
            <WebView key={browserKey} ref={webViewRef}
              source={{ uri: routerUrl }} style={styles.webView}
              originWhitelist={['http://*', 'https://*']}
              javaScriptEnabled domStorageEnabled sharedCookiesEnabled
              setSupportMultipleWindows={false} mixedContentMode="never"
              onShouldStartLoadWithRequest={allowNavigation}
              onLoadStart={() => setPageLoading(true)}
              onLoadEnd={() => setPageLoading(false)}
              onNavigationStateChange={navigation => {
                if (navigation.title) setPageTitle(navigation.title);
              }}
              onError={event => {
                setPageLoading(false);
                setPageError(event.nativeEvent.description || 'Could not connect to the router.');
              }} />
          )}

          {pageLoading && !pageError && (
            <View style={styles.loadingPill}>
              <ActivityIndicator color={C.blue} size="small" />
              <Text style={styles.loadingText}>Loading router page…</Text>
            </View>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: C.bg },
  content: { padding: 22, paddingBottom: 36 },
  topBar: { flexDirection: 'row', alignItems: 'center', marginTop: 8, marginBottom: 28 },
  logo: { width: 46, height: 46, borderRadius: 15, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  logoGlyph: { fontSize: 29, color: '#FFF', fontWeight: 'bold' },
  brandBlock: { flex: 1 },
  brandName: { color: C.text, fontSize: 14, fontWeight: '900', letterSpacing: 1 },
  brandSubtitle: { color: C.muted, fontSize: 9, marginTop: 4, letterSpacing: 1 },
  settingsButton: { width: 46, height: 46, borderRadius: 15, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  settingsGlyph: { color: C.text, fontSize: 22 },
  heroCard: { padding: 22, borderRadius: 25, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  eyebrow: { color: C.green, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  heroTitle: { color: C.text, fontSize: 30, fontWeight: '800', marginTop: 13, marginBottom: 8 },
  heroDescription: { color: C.muted, fontSize: 14, lineHeight: 22 },
  addressCard: { padding: 15, borderRadius: 15, backgroundColor: C.panel, marginTop: 20, marginBottom: 12 },
  smallLabel: { color: C.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  addressText: { color: C.text, fontSize: 17, fontWeight: '700', marginTop: 8 },
  primaryButton: { minHeight: 50, backgroundColor: C.blue, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, marginTop: 8 },
  primaryButtonText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  sectionTitle: { color: C.text, fontSize: 19, fontWeight: '800', marginTop: 27, marginBottom: 13 },
  actionCard: { minHeight: 76, backgroundColor: C.card, borderRadius: 17, padding: 15, flexDirection: 'row', alignItems: 'center', marginBottom: 11, borderWidth: 1, borderColor: C.border },
  actionIcon: { fontSize: 25, marginRight: 14 },
  actionCopy: { flex: 1 },
  actionTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  actionDescription: { color: C.muted, fontSize: 11, marginTop: 5 },
  chevron: { color: C.muted, fontSize: 26 },
  infoCard: { backgroundColor: C.card, borderRadius: 18, padding: 18, marginTop: 17, borderWidth: 1, borderColor: C.border },
  infoTitle: { color: C.text, fontSize: 15, fontWeight: '800', marginBottom: 5 },
  infoText: { color: C.muted, fontSize: 12, lineHeight: 20, marginTop: 7 },
  footer: { color: C.muted, textAlign: 'center', fontSize: 9, letterSpacing: 1, marginTop: 27 },
  backButton: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  backText: { color: C.blue, fontSize: 14, fontWeight: '800' },
  pageHeading: { color: C.text, fontSize: 30, fontWeight: '900', marginTop: 15 },
  pageDescription: { color: C.muted, marginTop: 7, lineHeight: 22 },
  input: { height: 52, borderRadius: 13, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, color: C.text, paddingHorizontal: 14, marginTop: 12, fontSize: 15 },
  errorText: { color: C.red, fontSize: 12, marginTop: 10 },
  browserContainer: { flex: 1, backgroundColor: '#FFF' },
  browserHeader: { minHeight: 72, backgroundColor: C.bg, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  browserBack: { width: 42, minHeight: 48, justifyContent: 'center' },
  browserBackText: { color: C.text, fontSize: 36 },
  browserTitleBlock: { flex: 1 },
  browserTitle: { color: C.text, fontWeight: '800', fontSize: 14 },
  browserAddress: { color: C.muted, fontSize: 10, marginTop: 3 },
  refreshButton: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  refreshText: { color: C.text, fontSize: 28 },
  webView: { flex: 1 },
  loadingPill: { position: 'absolute', bottom: 14, right: 14, backgroundColor: C.bg, padding: 10, borderRadius: 12, flexDirection: 'row', alignItems: 'center' },
  loadingText: { color: C.text, fontSize: 10, marginLeft: 8 },
  errorScreen: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 25 },
  errorHeading: { color: C.text, fontSize: 23, fontWeight: '800', marginBottom: 12 },
  errorDescription: { color: C.muted, fontSize: 13, textAlign: 'center', lineHeight: 21, marginBottom: 10 },
});
