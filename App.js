import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Pressable, SafeAreaView, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebView } from 'react-native-webview';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';

const DEFAULT_URL = 'http://192.168.8.1';
const ADDRESS_KEY = 'routerManager.routerAddress';
const CREDENTIALS_KEY = 'routerManager.routerCredentials.biometric';
const CREDENTIALS_FLAG = 'routerManager.hasSavedCredentials';

const SECURE_OPTIONS = {
  requireAuthentication: true,
  authenticationPrompt: 'Unlock your saved router login',
};

const C = {
  bg: '#08111F', card: '#111E30', panel: '#17283D', blue: '#3987F6',
  text: '#F4F7FC', muted: '#A0AEC0', border: '#25374D',
  green: '#39C995', red: '#FF7474', amber: '#F2B84B'
};

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) return true;

  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part =>
    !part || Array.from(part).some(character => character < '0' || character > '9')
  )) return false;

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
    const lower = input.toLowerCase();
    if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
      input = 'http://' + input;
    }

    const parsed = new URL(input);
    if (!['http:', 'https:'].includes(parsed.protocol) ||
        !isPrivateOrLocalHost(parsed.hostname) ||
        parsed.username || parsed.password) return null;

    parsed.hash = '';
    const normalized = parsed.toString();
    return normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  } catch {
    return null;
  }
}

function PrimaryButton({ title, onPress, disabled = false }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primaryButton,
        disabled && styles.disabledButton,
        pressed && !disabled && { opacity: 0.82 }
      ]}>
      <Text style={styles.primaryButtonText}>{title}</Text>
    </Pressable>
  );
}

function SmallButton({ title, onPress, disabled = false, accent = false }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [
        styles.smallButton,
        accent && styles.smallButtonAccent,
        disabled && styles.disabledButton,
        pressed && !disabled && { opacity: 0.78 }
      ]}>
      <Text style={[styles.smallButtonText, accent && styles.smallButtonAccentText]}>{title}</Text>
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
  const [browserPageUrl, setBrowserPageUrl] = useState(DEFAULT_URL);
  const [browserKey, setBrowserKey] = useState(0);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hasSavedCredentials, setHasSavedCredentials] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [credentialMessage, setCredentialMessage] = useState('');
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [fullScreen, setFullScreen] = useState(false);
  const webViewRef = useRef(null);

  useEffect(() => {
    let active = true;

    async function restoreLocalSettings() {
      try {
        const [
          savedAddress,
          savedFlag,
          canUseBiometric,
          biometricHardware,
          biometricEnrolled
        ] = await Promise.all([
          AsyncStorage.getItem(ADDRESS_KEY),
          AsyncStorage.getItem(CREDENTIALS_FLAG),
          SecureStore.canUseBiometricAuthentication(),
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync()
        ]);

        const validAddress = savedAddress ? normalizeRouterUrl(savedAddress) : null;
        if (!active) return;

        if (validAddress) {
          setRouterUrl(validAddress);
          setDraftUrl(validAddress);
        }
        setHasSavedCredentials(savedFlag === 'true');
        setBiometricAvailable(Boolean(canUseBiometric && biometricHardware && biometricEnrolled));
      } catch {
        if (active) setBiometricAvailable(false);
      }
    }

    restoreLocalSettings();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'browser') {
        if (fullScreen) {
          setFullScreen(false);
          return true;
        }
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
  }, [screen, fullScreen]);

  function openRouter() {
    setPageError('');
    setCredentialMessage('');
    setPageLoading(true);
    setPageTitle('Router Admin');
    setBrowserPageUrl(routerUrl);
    setZoomLevel(1);
    setFullScreen(false);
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
      await AsyncStorage.setItem(ADDRESS_KEY, valid);
      setRouterUrl(valid);
      setDraftUrl(valid);
      setFormError('');
      setScreen('home');
    } catch {
      setFormError('Could not save this router address on this device.');
    }
  }

  async function saveRouterCredentials() {
    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setFormError('Enter both the router username and password.');
      return;
    }

    try {
      const canUseSecureBiometric = await SecureStore.canUseBiometricAuthentication();
      if (!canUseSecureBiometric) {
        setBiometricAvailable(false);
        setFormError('No secure fingerprint or face authentication is enrolled. Set it up in Android Settings first.');
        return;
      }

      setCredentialBusy(true);
      setFormError('');

      await SecureStore.setItemAsync(
        CREDENTIALS_KEY,
        JSON.stringify({ username: cleanUsername, password }),
        {
          requireAuthentication: true,
          authenticationPrompt: 'Protect your router login with biometrics'
        }
      );

      await AsyncStorage.setItem(CREDENTIALS_FLAG, 'true');
      setHasSavedCredentials(true);
      setUsername('');
      setPassword('');
      setCredentialMessage('Login details saved in device-secure storage.');
      setBiometricAvailable(true);
    } catch (error) {
      setFormError('Credentials were not saved. Confirm your fingerprint prompt and try again.');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function removeRouterCredentials() {
    try {
      setCredentialBusy(true);
      await SecureStore.deleteItemAsync(CREDENTIALS_KEY, SECURE_OPTIONS);
      await AsyncStorage.removeItem(CREDENTIALS_FLAG);
      setHasSavedCredentials(false);
      setCredentialMessage('Saved router login removed from this device.');
      setFormError('');
    } catch {
      setFormError('Could not remove the saved login. Authenticate and try again.');
    } finally {
      setCredentialBusy(false);
    }
  }

  function postCredentialFillResult(ok, message) {
    setCredentialBusy(false);
    setCredentialMessage(message);
    if (!ok) setFormError(message);
    else setFormError('');
  }

  async function unlockAndFillLogin() {
    if (!hasSavedCredentials) {
      setCredentialMessage('Save your router login in Settings first.');
      return;
    }

    let credentials = null;

    try {
      const activeUrl = new URL(browserPageUrl);
      const routerHost = new URL(routerUrl).hostname;

      if (!isPrivateOrLocalHost(activeUrl.hostname) || activeUrl.hostname !== routerHost) {
        setCredentialMessage('Open your saved router login page before filling credentials.');
        return;
      }

      setCredentialBusy(true);
      setCredentialMessage('');

      const raw = await SecureStore.getItemAsync(CREDENTIALS_KEY, SECURE_OPTIONS);
      if (!raw) {
        await AsyncStorage.removeItem(CREDENTIALS_FLAG);
        setHasSavedCredentials(false);
        setCredentialBusy(false);
        setCredentialMessage('Saved credentials are unavailable. Please save them again.');
        return;
      }

      credentials = JSON.parse(raw);
      if (!credentials || typeof credentials.username !== 'string' ||
          typeof credentials.password !== 'string') {
        throw new Error('Stored credential format is invalid');
      }

      const userLiteral = JSON.stringify(credentials.username);
      const passLiteral = JSON.stringify(credentials.password);

      const injection = `
        (function () {
          try {
            const savedUsername = ${userLiteral};
            const savedPassword = ${passLiteral};
            const isVisible = function (element) {
              const style = window.getComputedStyle(element);
              return style.display !== 'none' && style.visibility !== 'hidden' &&
                element.getClientRects().length > 0;
            };
            const fields = Array.from(document.querySelectorAll('input')).filter(isVisible);
            const passwordField = fields.find(function (field) {
              return (field.type || '').toLowerCase() === 'password';
            });

            if (!passwordField) {
              window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
                JSON.stringify({ type: 'credential-fill', ok: false,
                  message: 'No password field found on this router page.' })
              );
              return true;
            }

            const possibleUserFields = fields.filter(function (field) {
              return field !== passwordField &&
                ['text', 'email', 'tel', ''].includes((field.type || '').toLowerCase());
            });

            const usernameField = possibleUserFields.find(function (field) {
              const hint = [
                field.name, field.id, field.autocomplete, field.placeholder,
                field.getAttribute('aria-label')
              ].join(' ').toLowerCase();
              return /user|login|account|email/.test(hint);
            }) || possibleUserFields[0];

            if (!usernameField) {
              window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
                JSON.stringify({ type: 'credential-fill', ok: false,
                  message: 'Username field was not found on this router page.' })
              );
              return true;
            }

            const setNativeValue = function (element, value) {
              const descriptor = Object.getOwnPropertyDescriptor(
                window.HTMLInputElement.prototype, 'value'
              );
              if (descriptor && descriptor.set) descriptor.set.call(element, value);
              else element.value = value;
              element.dispatchEvent(new Event('input', { bubbles: true }));
              element.dispatchEvent(new Event('change', { bubbles: true }));
            };

            setNativeValue(usernameField, savedUsername);
            setNativeValue(passwordField, savedPassword);
            usernameField.blur();
            passwordField.blur();

            window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
              JSON.stringify({ type: 'credential-fill', ok: true,
                message: 'Login details filled. Check the fields and tap Login on the router page.' })
            );
          } catch (error) {
            window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
              JSON.stringify({ type: 'credential-fill', ok: false,
                message: 'Could not fill this router login form.' })
            );
          }
          return true;
        })();
        true;
      `;

      if (!webViewRef.current) {
        setCredentialBusy(false);
        setCredentialMessage('Router page is not ready yet.');
        return;
      }

      webViewRef.current.injectJavaScript(injection);
      credentials = null;
    } catch (error) {
      setCredentialBusy(false);
      setCredentialMessage('Biometric unlock was cancelled or the saved login is unavailable. You can still sign in manually.');
    } finally {
      credentials = null;
    }
  }

  function refreshRouterPage() {
    setPageError('');
    setCredentialMessage('');
    setPageLoading(true);

    if (webViewRef.current) {
      webViewRef.current.reload();
    } else {
      setBrowserKey(value => value + 1);
    }
  }

  function changeZoom(direction) {
    const next = Math.max(0.65, Math.min(1.65, Number((zoomLevel + direction).toFixed(2))));
    setZoomLevel(next);
    webViewRef.current?.injectJavaScript(
      'document.documentElement.style.zoom = ' + JSON.stringify(String(next)) + '; true;'
    );
  }

  function resetZoom() {
    setZoomLevel(1);
    webViewRef.current?.injectJavaScript(
      'document.documentElement.style.zoom = "1"; true;'
    );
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

  function handleWebViewMessage(event) {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data && data.type === 'credential-fill') {
        postCredentialFillResult(Boolean(data.ok), String(data.message || ''));
      }
    } catch {
      // Ignore unrelated messages sent by the router page.
    }
  }

  function goToSettings() {
    setDraftUrl(routerUrl);
    setFormError('');
    setCredentialMessage('');
    setScreen('settings');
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
              style={styles.settingsButton} onPress={goToSettings}>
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

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Quick access</Text>
            {hasSavedCredentials && (
              <Text style={styles.secureStatus}>🔐 BIOMETRIC LOGIN SAVED</Text>
            )}
          </View>

          <Pressable style={styles.actionCard} onPress={openRouter}>
            <Text style={styles.actionIcon}>🌐</Text>
            <View style={styles.actionCopy}>
              <Text style={styles.actionTitle}>Router Login</Text>
              <Text style={styles.actionDescription}>Open the router sign-in page</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>

          <Pressable style={styles.actionCard} onPress={goToSettings}>
            <Text style={styles.actionIcon}>🔐</Text>
            <View style={styles.actionCopy}>
              <Text style={styles.actionTitle}>Secure Login</Text>
              <Text style={styles.actionDescription}>
                {hasSavedCredentials ? 'Unlock saved credentials with biometrics' : 'Save router login securely on this device'}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Before connecting</Text>
            <Text style={styles.infoText}>1. Connect your phone to your own router's Wi-Fi.</Text>
            <Text style={styles.infoText}>2. Make sure the router is switched on.</Text>
            <Text style={styles.infoText}>3. Sign in with your router administrator credentials.</Text>
          </View>
          <Text style={styles.footer}>ROUTER MANAGER • VERSION 1.1.0</Text>
        </ScrollView>
      )}

      {screen === 'settings' && (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable style={styles.backButton} onPress={() => setScreen('home')}>
            <Text style={styles.backText}>‹  BACK</Text>
          </Pressable>
          <Text style={styles.pageHeading}>Settings</Text>
          <Text style={styles.pageDescription}>Router address and secure login preferences.</Text>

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
            <View style={styles.sectionHeadingRow}>
              <Text style={styles.infoTitle}>Fingerprint Login</Text>
              <Text style={styles.biometricGlyph}>◉</Text>
            </View>
            <Text style={styles.infoText}>
              Save your router username and password once. They are protected by your device's biometric security and are only read after fingerprint or other enrolled biometric verification.
            </Text>

            <View style={[styles.statusPanel, biometricAvailable ? styles.statusGood : styles.statusWarning]}>
              <Text style={styles.statusPanelText}>
                {biometricAvailable
                  ? 'Biometric protection is available on this device.'
                  : 'Set up a fingerprint or face unlock in Android Settings before saving credentials.'}
              </Text>
            </View>

            <Text style={styles.smallLabel}>ROUTER USERNAME</Text>
            <TextInput accessibilityLabel="Router username" value={username}
              onChangeText={setUsername} style={styles.input}
              placeholder="Router administrator username"
              placeholderTextColor={C.muted} autoCapitalize="none"
              autoCorrect={false} textContentType="username" />

            <Text style={[styles.smallLabel, { marginTop: 16 }]}>ROUTER PASSWORD</Text>
            <TextInput accessibilityLabel="Router password" value={password}
              onChangeText={setPassword} style={styles.input}
              placeholder="Router administrator password"
              placeholderTextColor={C.muted} secureTextEntry
              autoCapitalize="none" autoCorrect={false}
              textContentType="password" />

            <PrimaryButton
              title={credentialBusy ? 'Please wait…' : 'Save Login with Biometric Protection'}
              onPress={saveRouterCredentials}
              disabled={credentialBusy || !biometricAvailable}
            />

            {hasSavedCredentials && (
              <SmallButton title="Remove Saved Login" onPress={removeRouterCredentials} disabled={credentialBusy} />
            )}

            {!!formError && <Text style={styles.errorText}>{formError}</Text>}
            {!!credentialMessage && <Text style={styles.successText}>{credentialMessage}</Text>}
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Privacy and security</Text>
            <Text style={styles.infoText}>Router address is stored locally on this device.</Text>
            <Text style={styles.infoText}>Router credentials are stored in Android Keystore-backed SecureStore with biometric access required.</Text>
            <Text style={styles.infoText}>Credentials are never uploaded to GitHub or a cloud service.</Text>
            <Text style={styles.infoText}>Changing or adding fingerprints can invalidate the protected login. Save it again if that happens.</Text>
            <Text style={styles.infoText}>The fingerprint unlocks the saved login inside this app; the router still verifies its own username and password.</Text>
          </View>
        </ScrollView>
      )}

      {screen === 'browser' && (
        <View style={styles.browserContainer}>
          {!fullScreen && (
            <View style={styles.browserHeader}>
              <View style={styles.browserTopRow}>
                <Pressable style={styles.browserBack} onPress={() => setScreen('home')}>
                  <Text style={styles.browserBackText}>‹</Text>
                </Pressable>
                <View style={styles.browserTitleBlock}>
                  <Text numberOfLines={1} style={styles.browserTitle}>{pageTitle}</Text>
                  <Text numberOfLines={1} style={styles.browserAddress}>{routerUrl}</Text>
                </View>
                <Pressable style={styles.refreshButton} onPress={refreshRouterPage}>
                  <Text style={styles.refreshText}>↻</Text>
                </Pressable>
                <Pressable style={styles.fullScreenButton} onPress={() => setFullScreen(true)}>
                  <Text style={styles.fullScreenText}>⛶</Text>
                </Pressable>
              </View>

              <View style={styles.browserTools}>
                <SmallButton title="A−" onPress={() => changeZoom(-0.1)} />
                <SmallButton title="100%" onPress={resetZoom} />
                <SmallButton title="A+" onPress={() => changeZoom(0.1)} />
                <View style={styles.toolbarSpacer} />
                <SmallButton
                  title={credentialBusy ? 'Unlocking…' : (hasSavedCredentials ? '◉  Fill Login' : 'Save Login')}
                  onPress={hasSavedCredentials ? unlockAndFillLogin : goToSettings}
                  disabled={credentialBusy}
                  accent={hasSavedCredentials}
                />
              </View>
            </View>
          )}

          {fullScreen && (
            <View style={styles.fullScreenOverlay}>
              <SmallButton title="Exit Full Screen" onPress={() => setFullScreen(false)} />
            </View>
          )}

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
            <WebView
              key={browserKey}
              ref={webViewRef}
              source={{ uri: routerUrl }}
              style={styles.webView}
              originWhitelist={['http://*', 'https://*']}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              setSupportMultipleWindows={false}
              mixedContentMode="never"
              setBuiltInZoomControls
              setDisplayZoomControls={false}
              onShouldStartLoadWithRequest={allowNavigation}
              onLoadStart={() => setPageLoading(true)}
              onLoadEnd={() => {
                setPageLoading(false);
                if (zoomLevel !== 1) {
                  webViewRef.current?.injectJavaScript(
                    'document.documentElement.style.zoom = ' + JSON.stringify(String(zoomLevel)) + '; true;'
                  );
                }
              }}
              onNavigationStateChange={navigation => {
                if (navigation.title) setPageTitle(navigation.title);
                if (navigation.url) setBrowserPageUrl(navigation.url);
              }}
              onMessage={handleWebViewMessage}
              onError={event => {
                setPageLoading(false);
                setPageError(event.nativeEvent.description || 'Could not connect to the router.');
              }}
            />
          )}

          {pageLoading && !pageError && (
            <View style={styles.loadingPill}>
              <ActivityIndicator color={C.blue} size="small" />
              <Text style={styles.loadingText}>Loading router page…</Text>
            </View>
          )}

          {!!credentialMessage && (
            <View style={styles.credentialToast}>
              <Text style={styles.credentialToastText}>{credentialMessage}</Text>
              <Pressable onPress={() => setCredentialMessage('')}>
                <Text style={styles.toastDismiss}>×</Text>
              </Pressable>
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
  primaryButton: { minHeight: 50, backgroundColor: C.blue, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, marginTop: 10 },
  primaryButtonText: { color: '#FFF', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  disabledButton: { opacity: 0.45 },
  smallButton: { minHeight: 38, paddingHorizontal: 11, borderRadius: 11, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { color: C.text, fontSize: 11, fontWeight: '800' },
  smallButtonAccent: { backgroundColor: C.blue, borderColor: C.blue },
  smallButtonAccentText: { color: '#FFF' },
  sectionHeader: { marginTop: 27, marginBottom: 13 },
  sectionTitle: { color: C.text, fontSize: 19, fontWeight: '800' },
  secureStatus: { color: C.green, fontSize: 9, fontWeight: '800', marginTop: 6, letterSpacing: 0.7 },
  actionCard: { minHeight: 76, backgroundColor: C.card, borderRadius: 17, padding: 15, flexDirection: 'row', alignItems: 'center', marginBottom: 11, borderWidth: 1, borderColor: C.border },
  actionIcon: { fontSize: 25, marginRight: 14 },
  actionCopy: { flex: 1 },
  actionTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  actionDescription: { color: C.muted, fontSize: 11, marginTop: 5 },
  chevron: { color: C.muted, fontSize: 26 },
  infoCard: { backgroundColor: C.card, borderRadius: 18, padding: 18, marginTop: 17, borderWidth: 1, borderColor: C.border },
  infoTitle: { color: C.text, fontSize: 15, fontWeight: '800', marginBottom: 5, flex: 1 },
  infoText: { color: C.muted, fontSize: 12, lineHeight: 20, marginTop: 7 },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center' },
  biometricGlyph: { color: C.green, fontSize: 22, marginLeft: 10 },
  statusPanel: { padding: 12, borderRadius: 12, marginTop: 14, marginBottom: 18 },
  statusGood: { backgroundColor: '#12392F' },
  statusWarning: { backgroundColor: '#453719' },
  statusPanelText: { color: C.text, fontSize: 11, lineHeight: 17 },
  input: { minHeight: 50, borderRadius: 13, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, color: C.text, paddingHorizontal: 14, marginTop: 10, fontSize: 15 },
  errorText: { color: C.red, fontSize: 12, lineHeight: 18, marginTop: 12 },
  successText: { color: C.green, fontSize: 12, lineHeight: 18, marginTop: 12 },
  footer: { color: C.muted, textAlign: 'center', fontSize: 9, letterSpacing: 1, marginTop: 27 },
  backButton: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  backText: { color: C.blue, fontSize: 14, fontWeight: '800' },
  pageHeading: { color: C.text, fontSize: 30, fontWeight: '900', marginTop: 15 },
  pageDescription: { color: C.muted, marginTop: 7, lineHeight: 22 },
  browserContainer: { flex: 1, backgroundColor: '#FFF' },
  browserHeader: { backgroundColor: C.bg, paddingHorizontal: 10, paddingBottom: 9 },
  browserTopRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center' },
  browserBack: { width: 36, minHeight: 46, justifyContent: 'center' },
  browserBackText: { color: C.text, fontSize: 34 },
  browserTitleBlock: { flex: 1 },
  browserTitle: { color: C.text, fontWeight: '800', fontSize: 13 },
  browserAddress: { color: C.muted, fontSize: 9, marginTop: 3 },
  refreshButton: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  refreshText: { color: C.text, fontSize: 25 },
  fullScreenButton: { width: 36, height: 42, alignItems: 'center', justifyContent: 'center' },
  fullScreenText: { color: C.text, fontSize: 23 },
  browserTools: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toolbarSpacer: { flex: 1 },
  webView: { flex: 1, backgroundColor: '#FFF' },
  loadingPill: { position: 'absolute', bottom: 14, right: 14, backgroundColor: C.bg, padding: 10, borderRadius: 12, flexDirection: 'row', alignItems: 'center' },
  loadingText: { color: C.text, fontSize: 10, marginLeft: 8 },
  errorScreen: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 25 },
  errorHeading: { color: C.text, fontSize: 23, fontWeight: '800', marginBottom: 12 },
  errorDescription: { color: C.muted, fontSize: 13, textAlign: 'center', lineHeight: 21, marginBottom: 10 },
  fullScreenOverlay: { position: 'absolute', zIndex: 10, top: 12, right: 12 },
  credentialToast: { position: 'absolute', zIndex: 20, bottom: 20, left: 14, right: 14, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 13, paddingVertical: 11, paddingLeft: 14, paddingRight: 8, flexDirection: 'row', alignItems: 'center' },
  credentialToastText: { color: C.text, flex: 1, fontSize: 11, lineHeight: 16 },
  toastDismiss: { color: C.muted, fontSize: 23, paddingHorizontal: 7 },
});
