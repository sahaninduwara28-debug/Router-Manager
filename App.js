import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Pressable, SafeAreaView, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebView } from 'react-native-webview';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';

const DEFAULT_URL = 'http://192.168.8.1';
const PROFILES_KEY = 'routerManager.routerProfiles.v2';
const ACTIVE_PROFILE_KEY = 'routerManager.activeProfile.v2';

// V1.1 keys are retained so the existing Dialog-router login migrates without
// asking the user to type credentials again.
const LEGACY_ADDRESS_KEY = 'routerManager.routerAddress';
const LEGACY_CREDENTIALS_KEY = 'routerManager.routerCredentials.biometric';
const LEGACY_CREDENTIALS_FLAG = 'routerManager.hasSavedCredentials';

const SECURE_OPTIONS = {
  requireAuthentication: true,
  authenticationPrompt: 'Unlock this router login',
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

function defaultVpnPanelUrl(routerUrl) {
  const host = hostFromUrl(routerUrl);
  if (host === '192.168.8.1') return 'http://192.168.8.1:90';
  return '';
}

function hostFromUrl(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function originFromUrl(value) {
  try {
    return new URL(value).origin.toLowerCase();
  } catch {
    return '';
  }
}

function credentialKeyFor(profile) {
  if (profile.id === 'legacy-main') return LEGACY_CREDENTIALS_KEY;
  return 'routerManager.credentials.' + profile.id;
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

function SmallButton({ title, onPress, disabled = false, accent = false, danger = false }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [
        styles.smallButton,
        accent && styles.smallButtonAccent,
        danger && styles.smallButtonDanger,
        disabled && styles.disabledButton,
        pressed && !disabled && { opacity: 0.78 }
      ]}>
      <Text style={[
        styles.smallButtonText,
        accent && styles.smallButtonAccentText,
        danger && styles.smallButtonDangerText
      ]}>{title}</Text>
    </Pressable>
  );
}

export default function App() {
  const [screen, setScreen] = useState('home');
  const [profiles, setProfiles] = useState([]);
  const [activeProfileId, setActiveProfileId] = useState('');
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [editingProfileId, setEditingProfileId] = useState(null);
  const [profileName, setProfileName] = useState('');
  const [profileBrand, setProfileBrand] = useState('');
  const [draftUrl, setDraftUrl] = useState(DEFAULT_URL);
  const [draftVpnPanelUrl, setDraftVpnPanelUrl] = useState(defaultVpnPanelUrl(DEFAULT_URL));

  const [formError, setFormError] = useState('');
  const [pageError, setPageError] = useState('');
  const [pageLoading, setPageLoading] = useState(false);
  const [pageTitle, setPageTitle] = useState('Router Admin');
  const [browserPageUrl, setBrowserPageUrl] = useState(DEFAULT_URL);
  const [browserTargetUrl, setBrowserTargetUrl] = useState(DEFAULT_URL);
  const [browserMode, setBrowserMode] = useState('router');
  const [browserKey, setBrowserKey] = useState(0);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [credentialMessage, setCredentialMessage] = useState('');
  const [credentialBusy, setCredentialBusy] = useState(false);

  const [zoomLevel, setZoomLevel] = useState(1);
  const [fullScreen, setFullScreen] = useState(false);
  const webViewRef = useRef(null);

  const activeProfile = profiles.find(profile => profile.id === activeProfileId) || profiles[0] || null;
  const activeUrl = activeProfile ? activeProfile.url : DEFAULT_URL;
  const hasSavedCredentials = Boolean(
    activeProfile &&
    activeProfile.hasCredentials &&
    activeProfile.credentialOrigin === originFromUrl(activeProfile.url)
  );

  function persistProfiles(nextProfiles) {
    setProfiles(nextProfiles);
    AsyncStorage.setItem(PROFILES_KEY, JSON.stringify(nextProfiles)).catch(() => {
      setFormError('Could not save router profiles on this device.');
    });
  }

  async function selectProfile(profileId) {
    const profile = profiles.find(item => item.id === profileId);
    if (!profile) return;
    setActiveProfileId(profileId);
    try {
      await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, profileId);
    } catch {
      // The selected profile still works for this session.
    }
    setCredentialMessage('');
  }

  useEffect(() => {
    let active = true;

    async function restoreProfiles() {
      try {
        const [
          rawProfiles,
          legacyAddress,
          legacyFlag,
          savedActiveId,
          secureBiometric,
          biometricHardware,
          biometricEnrolled
        ] = await Promise.all([
          AsyncStorage.getItem(PROFILES_KEY),
          AsyncStorage.getItem(LEGACY_ADDRESS_KEY),
          AsyncStorage.getItem(LEGACY_CREDENTIALS_FLAG),
          AsyncStorage.getItem(ACTIVE_PROFILE_KEY),
          SecureStore.canUseBiometricAuthentication(),
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync()
        ]);

        let loaded = [];
        if (rawProfiles) {
          try {
            const parsed = JSON.parse(rawProfiles);
            if (Array.isArray(parsed)) {
              loaded = parsed.map(item => {
                const validUrl = normalizeRouterUrl(item && item.url);
                if (!item || typeof item.id !== 'string' || !validUrl) return null;
                return {
                  id: item.id,
                  name: String(item.name || 'My Router'),
                  brand: String(item.brand || 'Generic router'),
                  url: validUrl,
                  vpnPanelUrl: (() => {
                    const panel = normalizeRouterUrl(item.vpnPanelUrl) || defaultVpnPanelUrl(validUrl);
                    return panel && hostFromUrl(panel) === hostFromUrl(validUrl) ? panel : '';
                  })(),
                  hasCredentials: Boolean(item.hasCredentials),
                  credentialOrigin: String(item.credentialOrigin || (item.hasCredentials ? originFromUrl(validUrl) : ''))
                };
              }).filter(Boolean);
            }
          } catch {
            loaded = [];
          }
        }

        // One-time migration from V1.1: preserve the existing router and its
        // biometric-protected SecureStore entry as the first profile. An
        // intentionally empty V2 profile list must stay empty after restart.
        if (rawProfiles === null) {
          const legacyUrl = normalizeRouterUrl(legacyAddress || DEFAULT_URL) || DEFAULT_URL;
          const isLegacyInstall = Boolean(legacyAddress || legacyFlag === 'true');
          loaded = [{
            id: 'legacy-main',
            name: isLegacyInstall ? 'My Existing Router' : 'My First Router',
            brand: isLegacyInstall ? 'Imported from V1.1' : 'Generic router',
            url: legacyUrl,
            vpnPanelUrl: defaultVpnPanelUrl(legacyUrl),
            hasCredentials: legacyFlag === 'true',
            credentialOrigin: legacyFlag === 'true' ? originFromUrl(legacyUrl) : ''
          }];
          await AsyncStorage.setItem(PROFILES_KEY, JSON.stringify(loaded));
          await AsyncStorage.removeItem(LEGACY_ADDRESS_KEY);
          await AsyncStorage.removeItem(LEGACY_CREDENTIALS_FLAG);
        }

        const selectedId = loaded.some(item => item.id === savedActiveId)
          ? savedActiveId
          : loaded[0].id;

        if (!active) return;
        setProfiles(loaded);
        setActiveProfileId(selectedId);
        setBiometricAvailable(Boolean(secureBiometric && biometricHardware && biometricEnrolled));
      } catch {
        if (active) {
          setProfiles([]);
          setBiometricAvailable(false);
        }
      } finally {
        if (active) setProfilesLoading(false);
      }
    }

    restoreProfiles();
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

  function startAddRouter() {
    setEditingProfileId(null);
    setProfileName('');
    setProfileBrand('');
    setDraftUrl(DEFAULT_URL);
    setDraftVpnPanelUrl('');
    setUsername('');
    setPassword('');
    setFormError('');
    setCredentialMessage('');
    setScreen('settings');
  }

  function startEditRouter(profile) {
    setEditingProfileId(profile.id);
    setActiveProfileId(profile.id);
    AsyncStorage.setItem(ACTIVE_PROFILE_KEY, profile.id).catch(() => {});
    setProfileName(profile.name);
    setProfileBrand(profile.brand);
    setDraftUrl(profile.url);
    setDraftVpnPanelUrl(profile.vpnPanelUrl || defaultVpnPanelUrl(profile.url));
    setUsername('');
    setPassword('');
    setFormError('');
    setCredentialMessage('');
    setScreen('settings');
  }

  async function saveRouterProfile() {
    const name = profileName.trim();
    const validUrl = normalizeRouterUrl(draftUrl);
    const validVpnPanelUrl = draftVpnPanelUrl.trim()
      ? normalizeRouterUrl(draftVpnPanelUrl)
      : '';
    if (!name) {
      setFormError('Enter a name for this router.');
      return;
    }
    if (!validUrl) {
      setFormError('Enter a private local router address, such as 192.168.1.1 or 192.168.8.1.');
      return;
    }
    if (draftVpnPanelUrl.trim() && !validVpnPanelUrl) {
      setFormError('Enter a valid private local VPN panel address, or leave it blank.');
      return;
    }
    if (validVpnPanelUrl && hostFromUrl(validVpnPanelUrl) !== hostFromUrl(validUrl)) {
      setFormError('The VPN panel must use the same local router address as this router profile.');
      return;
    }

    const previous = editingProfileId
      ? profiles.find(item => item.id === editingProfileId)
      : null;
    const endpointChanged = previous && originFromUrl(previous.url) !== originFromUrl(validUrl);

    const nextProfile = {
      id: previous ? previous.id : 'router-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      name,
      brand: profileBrand.trim() || 'Generic router',
      url: validUrl,
      vpnPanelUrl: validVpnPanelUrl || '',
      hasCredentials: endpointChanged ? false : Boolean(previous && previous.hasCredentials),
      credentialOrigin: endpointChanged ? '' : String(previous && previous.credentialOrigin || '')
    };

    const nextProfiles = previous
      ? profiles.map(item => item.id === previous.id ? nextProfile : item)
      : [...profiles, nextProfile];

    persistProfiles(nextProfiles);
    setActiveProfileId(nextProfile.id);
    setEditingProfileId(nextProfile.id);
    setProfileName(nextProfile.name);
    setProfileBrand(nextProfile.brand);
    setDraftUrl(nextProfile.url);
    setDraftVpnPanelUrl(nextProfile.vpnPanelUrl);
    try {
      await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, nextProfile.id);
    } catch {
      // The in-memory selection is still active.
    }

    setFormError('');
    if (endpointChanged) {
      setCredentialMessage('Router address changed. Save its login again before using biometric fill.');
    } else {
      setCredentialMessage('Router profile saved. You can now save its biometric-protected login below.');
    }
    setScreen('settings');
  }

  function openRouter(profile = activeProfile) {
    if (!profile) {
      startAddRouter();
      return;
    }

    selectProfile(profile.id);
    setPageError('');
    setCredentialMessage('');
    setPageLoading(true);
    setBrowserMode('router');
    setBrowserTargetUrl(profile.url);
    setPageTitle(profile.name + ' · Router Admin');
    setBrowserPageUrl(profile.url);
    setZoomLevel(1);
    setFullScreen(false);
    setBrowserKey(value => value + 1);
    setScreen('browser');
  }

  function openVpnPanel(profile = activeProfile) {
    if (!profile || !profile.vpnPanelUrl) {
      if (profile) startEditRouter(profile);
      return;
    }

    selectProfile(profile.id);
    setPageError('');
    setCredentialMessage('');
    setPageLoading(true);
    setBrowserMode('vpn');
    setBrowserTargetUrl(profile.vpnPanelUrl);
    setPageTitle(profile.name + ' · VPN Panel');
    setBrowserPageUrl(profile.vpnPanelUrl);
    setZoomLevel(1);
    setFullScreen(false);
    setBrowserKey(value => value + 1);
    setScreen('browser');
  }

  async function saveRouterCredentials() {
    if (!activeProfile) return;

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setFormError('Enter both the router username and password.');
      return;
    }

    try {
      const [canUseSecureBiometric, hardware, enrolled] = await Promise.all([
        SecureStore.canUseBiometricAuthentication(),
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync()
      ]);

      if (!canUseSecureBiometric || !hardware || !enrolled) {
        setBiometricAvailable(false);
        setFormError('Set up fingerprint or face unlock in your phone settings before saving router credentials.');
        return;
      }

      setCredentialBusy(true);
      setFormError('');

      await SecureStore.setItemAsync(
        credentialKeyFor(activeProfile),
        JSON.stringify({ username: cleanUsername, password }),
        {
          requireAuthentication: true,
          authenticationPrompt: 'Protect ' + activeProfile.name + ' login with biometrics'
        }
      );

      const nextProfiles = profiles.map(item => item.id === activeProfile.id
        ? {
            ...item,
            hasCredentials: true,
            credentialOrigin: originFromUrl(item.url)
          }
        : item);

      persistProfiles(nextProfiles);
      setUsername('');
      setPassword('');
      setCredentialMessage(activeProfile.name + ' login saved securely on this device.');
      setBiometricAvailable(true);
    } catch {
      setFormError('Credentials were not saved. Confirm your fingerprint prompt and try again.');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function removeRouterCredentials() {
    if (!activeProfile) return;

    try {
      setCredentialBusy(true);
      await SecureStore.deleteItemAsync(credentialKeyFor(activeProfile), SECURE_OPTIONS);
      if (activeProfile.id === 'legacy-main') {
        await AsyncStorage.removeItem(LEGACY_CREDENTIALS_FLAG);
      }

      const nextProfiles = profiles.map(item => item.id === activeProfile.id
        ? { ...item, hasCredentials: false, credentialOrigin: '' }
        : item);

      persistProfiles(nextProfiles);
      setCredentialMessage('Saved login removed from ' + activeProfile.name + '.');
      setFormError('');
    } catch {
      setFormError('Could not remove the saved login. Authenticate and try again.');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function deleteRouterProfile(profile) {
    if (!profile) return;

    Alert.alert(
      'Delete router profile?',
      'This removes ' + profile.name + ' from this app. Its protected login will also be deleted where possible.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await SecureStore.deleteItemAsync(credentialKeyFor(profile), SECURE_OPTIONS);
            } catch {
              // Remove the profile even if Android cannot unlock the old secret now.
            }

            if (profile.id === 'legacy-main') {
              await AsyncStorage.removeItem(LEGACY_CREDENTIALS_FLAG).catch(() => {});
            }

            const next = profiles.filter(item => item.id !== profile.id);
            persistProfiles(next);

            if (profile.id === activeProfileId) {
              const nextActive = next[0] || null;
              setActiveProfileId(nextActive ? nextActive.id : '');
              if (nextActive) {
                await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, nextActive.id).catch(() => {});
              } else {
                await AsyncStorage.removeItem(ACTIVE_PROFILE_KEY).catch(() => {});
              }
            }
          }
        }
      ]
    );
  }

  function postCredentialFillResult(ok, message) {
    setCredentialBusy(false);
    setCredentialMessage(message);
    if (!ok) setFormError(message);
    else setFormError('');
  }

  async function unlockAndFillLogin() {
    if (!activeProfile || !hasSavedCredentials) {
      setCredentialMessage('Save this router login in Settings first.');
      return;
    }
    if (browserMode !== 'router') {
      setCredentialMessage('Router credentials are only filled on the router admin login page, not the VPN panel.');
      return;
    }

    try {
      const activePage = new URL(browserPageUrl);
      const routerHost = hostFromUrl(activeProfile.url);

      // Credentials are profile-specific and may only be filled into the exact
      // host saved with that profile.
      if (!isPrivateOrLocalHost(activePage.hostname) ||
          activePage.hostname.toLowerCase() !== routerHost ||
          activeProfile.credentialOrigin !== originFromUrl(activeProfile.url) ||
          activePage.origin.toLowerCase() !== originFromUrl(activeProfile.url)) {
        setCredentialMessage('For security, open this router profile login page before filling its saved credentials.');
        return;
      }

      setCredentialBusy(true);
      setCredentialMessage('');

      const raw = await SecureStore.getItemAsync(credentialKeyFor(activeProfile), {
        ...SECURE_OPTIONS,
        authenticationPrompt: 'Unlock ' + activeProfile.name + ' login'
      });

      if (!raw) {
        const nextProfiles = profiles.map(item => item.id === activeProfile.id
          ? { ...item, hasCredentials: false, credentialOrigin: '' }
          : item);
        persistProfiles(nextProfiles);
        setCredentialBusy(false);
        setCredentialMessage('Saved credentials are unavailable. Please save this router login again.');
        return;
      }

      const credentials = JSON.parse(raw);
      if (!credentials ||
          typeof credentials.username !== 'string' ||
          typeof credentials.password !== 'string') {
        throw new Error('Stored credential format is invalid');
      }

      const userLiteral = JSON.stringify(credentials.username);
      const passLiteral = JSON.stringify(credentials.password);

      const injection = [
        '(function(){try{',
        'const savedUsername=' + userLiteral + ';',
        'const savedPassword=' + passLiteral + ';',
        'const isVisible=function(e){const s=window.getComputedStyle(e);return s.display!=="none"&&s.visibility!=="hidden"&&e.getClientRects().length>0;};',
        'const fields=Array.from(document.querySelectorAll("input")).filter(isVisible);',
        'const passwordField=fields.find(e=>(e.type||"").toLowerCase()==="password");',
        'if(!passwordField){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:"credential-fill",ok:false,message:"No password field found on this router page."}));return true;}',
        'const candidates=fields.filter(e=>e!==passwordField&&["text","email","tel",""].includes((e.type||"").toLowerCase()));',
        'const usernameField=candidates.find(e=>[e.name,e.id,e.autocomplete,e.placeholder,e.getAttribute("aria-label")].join(" ").toLowerCase().match(/user|login|account|email/))||candidates[0];',
        'if(!usernameField){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:"credential-fill",ok:false,message:"Username field was not found on this router page."}));return true;}',
        'const setValue=function(e,v){const d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value");if(d&&d.set)d.set.call(e,v);else e.value=v;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));};',
        'setValue(usernameField,savedUsername);setValue(passwordField,savedPassword);usernameField.blur();passwordField.blur();',
        'window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:"credential-fill",ok:true,message:"Login details filled for this router. Check the fields and tap Login."}));',
        '}catch(e){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:"credential-fill",ok:false,message:"Could not fill this router login form."}));}return true;})();true;'
      ].join('');

      if (!webViewRef.current) {
        setCredentialBusy(false);
        setCredentialMessage('Router page is not ready yet.');
        return;
      }

      webViewRef.current.injectJavaScript(injection);
    } catch {
      setCredentialBusy(false);
      setCredentialMessage('Biometric unlock was cancelled or the saved login is unavailable. You can still sign in manually.');
    }
  }

  function refreshRouterPage() {
    setPageError('');
    setCredentialMessage('');
    setPageLoading(true);
    if (webViewRef.current) webViewRef.current.reload();
    else setBrowserKey(value => value + 1);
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
    webViewRef.current?.injectJavaScript('document.documentElement.style.zoom = "1"; true;');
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
      // Ignore unrelated messages from the router admin page.
    }
  }

  function goToSettings() {
    if (!activeProfile) {
      startAddRouter();
      return;
    }
    startEditRouter(activeProfile);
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
              <Text style={styles.brandSubtitle}>UNIVERSAL LOCAL ROUTER ACCESS</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Edit selected router"
              style={styles.settingsButton} onPress={goToSettings}>
              <Text style={styles.settingsGlyph}>⚙</Text>
            </Pressable>
          </View>

          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>UNIVERSAL ROUTER MANAGER</Text>
            <Text style={styles.heroTitle}>Your networks. One app.</Text>
            <Text style={styles.heroDescription}>
              Save and switch between the local routers you own or are authorized to manage.
            </Text>
            {activeProfile ? (
              <View style={styles.addressCard}>
                <Text style={styles.smallLabel}>ACTIVE ROUTER</Text>
                <Text style={styles.addressText}>{activeProfile.name}</Text>
                <Text style={styles.mutedSmall}>{activeProfile.brand} · {activeProfile.url}</Text>
                <Text style={styles.savedStatus}>
                  {hasSavedCredentials ? '◉  BIOMETRIC LOGIN SAVED' : 'MANUAL ROUTER LOGIN'}
                </Text>
              </View>
            ) : (
              <View style={styles.addressCard}>
                <Text style={styles.addressText}>No routers added yet</Text>
                <Text style={styles.mutedSmall}>Add your first router to get started.</Text>
              </View>
            )}
            <PrimaryButton title="Open Active Router  →" onPress={() => openRouter(activeProfile)} disabled={!activeProfile} />
            {activeProfile && activeProfile.vpnPanelUrl ? (
              <SmallButton title="Open VPN Panel  ↗" onPress={() => openVpnPanel(activeProfile)} accent />
            ) : null}
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My Routers</Text>
            <SmallButton title="+ Add Router" onPress={startAddRouter} accent />
          </View>

          {profilesLoading ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator color={C.blue} />
              <Text style={styles.mutedSmall}>Loading saved routers…</Text>
            </View>
          ) : profiles.length === 0 ? (
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Add your first router</Text>
              <Text style={styles.infoText}>Enter its local admin address, then save its login with fingerprint protection if your phone supports biometrics.</Text>
              <PrimaryButton title="Add Router" onPress={startAddRouter} />
            </View>
          ) : (
            profiles.map(profile => {
              const selected = profile.id === (activeProfile && activeProfile.id);
              const saved = profile.hasCredentials && profile.credentialOrigin === originFromUrl(profile.url);
              return (
                <View key={profile.id} style={[styles.profileCard, selected && styles.profileCardSelected]}>
                  <Pressable style={styles.profileMain} onPress={() => selectProfile(profile.id)}>
                    <View style={styles.profileIcon}>
                      <Text style={styles.profileIconText}>⌁</Text>
                    </View>
                    <View style={styles.profileCopy}>
                      <Text style={styles.actionTitle}>{profile.name}</Text>
                      <Text style={styles.actionDescription}>{profile.brand}</Text>
                      <Text style={styles.profileUrl}>{profile.url}</Text>
                      <Text style={saved ? styles.savedStatus : styles.profileManualStatus}>
                        {saved ? '◉  Fingerprint login saved' : 'Manual login'}
                      </Text>
                    </View>
                    <Text style={styles.chevron}>{selected ? '✓' : '›'}</Text>
                  </Pressable>
                  <View style={styles.profileActions}>
                    <SmallButton title="Open" onPress={() => openRouter(profile)} accent={selected} />
                    <SmallButton title="Edit" onPress={() => startEditRouter(profile)} />
                    <SmallButton title="Delete" onPress={() => deleteRouterProfile(profile)} danger />
                  </View>
                </View>
              );
            })
          )}

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Universal compatibility</Text>
            <Text style={styles.infoText}>The app can open supported private/local router admin addresses. Advanced controls such as connected-device lists, Wi-Fi changes and reboot are model- and firmware-dependent; they will only be enabled when a router's supported admin interface or documented local API is confirmed.</Text>
          </View>
          <Text style={styles.footer}>ROUTER MANAGER • VERSION 2.0.0</Text>
        </ScrollView>
      )}

      {screen === 'settings' && (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable style={styles.backButton} onPress={() => setScreen('home')}>
            <Text style={styles.backText}>‹  BACK</Text>
          </Pressable>
          <Text style={styles.pageHeading}>{editingProfileId ? 'Edit Router' : 'Add Router'}</Text>
          <Text style={styles.pageDescription}>Create a separate profile for each router. Router details are stored locally on this phone.</Text>

          <View style={styles.infoCard}>
            <Text style={styles.smallLabel}>ROUTER NAME</Text>
            <TextInput accessibilityLabel="Router name" value={profileName}
              onChangeText={setProfileName} style={styles.input}
              placeholder="e.g. Home Router" placeholderTextColor={C.muted}
              autoCapitalize="words" autoCorrect={false} />

            <Text style={[styles.smallLabel, { marginTop: 16 }]}>BRAND / MODEL (OPTIONAL)</Text>
            <TextInput accessibilityLabel="Router brand or model" value={profileBrand}
              onChangeText={setProfileBrand} style={styles.input}
              placeholder="e.g. Dialog, Huawei, TP-Link, ZTE"
              placeholderTextColor={C.muted} autoCapitalize="words" autoCorrect={false} />

            <Text style={[styles.smallLabel, { marginTop: 16 }]}>LOCAL ADMIN ADDRESS</Text>
            <TextInput accessibilityLabel="Router address" value={draftUrl}
              onChangeText={setDraftUrl} style={styles.input}
              placeholder="192.168.1.1" placeholderTextColor={C.muted}
              autoCapitalize="none" autoCorrect={false} keyboardType="url" />

            <Text style={[styles.smallLabel, { marginTop: 16 }]}>VPN PANEL ADDRESS (OPTIONAL)</Text>
            <TextInput accessibilityLabel="VPN panel address" value={draftVpnPanelUrl}
              onChangeText={setDraftVpnPanelUrl} style={styles.input}
              placeholder="e.g. 192.168.8.1:90" placeholderTextColor={C.muted}
              autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            <Text style={styles.infoText}>Optional local panel on the same router. For your Dialog router, the known panel address is pre-filled as http://192.168.8.1:90.</Text>

            {!!formError && <Text style={styles.errorText}>{formError}</Text>}
            <PrimaryButton title={editingProfileId ? 'Save Router Changes' : 'Add Router Profile'} onPress={saveRouterProfile} />
          </View>

          {!!activeProfile && editingProfileId === activeProfile.id && (
            <View style={styles.infoCard}>
              <View style={styles.sectionHeadingRow}>
                <Text style={styles.infoTitle}>Fingerprint Login</Text>
                <Text style={styles.biometricGlyph}>◉</Text>
              </View>
              <Text style={styles.infoText}>Save credentials separately for this router. The fingerprint unlocks the stored login; the router still checks its own username and password.</Text>

              <View style={[styles.statusPanel, biometricAvailable ? styles.statusGood : styles.statusWarning]}>
                <Text style={styles.statusPanelText}>
                  {biometricAvailable
                    ? 'Fingerprint or face authentication is available on this device.'
                    : 'Set up fingerprint or face unlock in Android Settings before saving credentials.'}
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
                title={credentialBusy ? 'Please wait…' : 'Save This Router Login Securely'}
                onPress={saveRouterCredentials}
                disabled={credentialBusy || !biometricAvailable}
              />

              {hasSavedCredentials && (
                <SmallButton title="Remove Saved Login" onPress={removeRouterCredentials} disabled={credentialBusy} danger />
              )}

              {!!formError && <Text style={styles.errorText}>{formError}</Text>}
              {!!credentialMessage && <Text style={styles.successText}>{credentialMessage}</Text>}
            </View>
          )}

          {editingProfileId && activeProfile && editingProfileId !== activeProfile.id && (
            <View style={styles.infoCard}>
              <Text style={styles.infoText}>Select this router on the Home screen to manage its fingerprint-protected credentials.</Text>
            </View>
          )}

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Security & compatibility</Text>
            <Text style={styles.infoText}>Only private/local router addresses are accepted. The app does not bypass router authentication or discover passwords.</Text>
            <Text style={styles.infoText}>Each router profile keeps its own protected login. Credentials are not uploaded to GitHub or a cloud service.</Text>
            <Text style={styles.infoText}>Changing a router profile's IP host disables its previous saved-login shortcut until credentials are saved again.</Text>
          </View>
        </ScrollView>
      )}

      {screen === 'browser' && activeProfile && (
        <View style={styles.browserContainer}>
          {!fullScreen && (
            <View style={styles.browserHeader}>
              <View style={styles.browserTopRow}>
                <Pressable style={styles.browserBack} onPress={() => setScreen('home')}>
                  <Text style={styles.browserBackText}>‹</Text>
                </Pressable>
                <View style={styles.browserTitleBlock}>
                  <Text numberOfLines={1} style={styles.browserTitle}>{pageTitle}</Text>
                  <Text numberOfLines={1} style={styles.browserAddress}>{browserTargetUrl}</Text>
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
                {browserMode === 'router' && activeProfile.vpnPanelUrl ? (
                  <SmallButton title="VPN Panel" onPress={() => openVpnPanel(activeProfile)} />
                ) : (
                  <SmallButton title="Router" onPress={() => openRouter(activeProfile)} />
                )}
                {browserMode === 'router' && (
                  <SmallButton
                    title={credentialBusy ? 'Unlocking…' : (hasSavedCredentials ? '◉  Fill Login' : 'Save Login')}
                    onPress={hasSavedCredentials
                      ? unlockAndFillLogin
                      : () => {
                          startEditRouter(activeProfile);
                        }}
                    disabled={credentialBusy}
                    accent={hasSavedCredentials}
                  />
                )}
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
              <Text style={styles.errorDescription}>Connect your phone to {activeProfile.name}'s Wi-Fi network and check the local address.</Text>
              <PrimaryButton title="Try Again" onPress={refreshRouterPage} />
            </View>
          ) : (
            <WebView
              key={browserKey}
              ref={webViewRef}
              source={{ uri: browserTargetUrl }}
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
                setPageError(event.nativeEvent.description || 'Could not connect to this router.');
              }}
            />
          )}

          {pageLoading && !pageError && (
            <View style={styles.loadingPill}>
              <ActivityIndicator color={C.blue} size="small" />
              <Text style={styles.loadingText}>Loading {activeProfile.name}…</Text>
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
  heroTitle: { color: C.text, fontSize: 28, fontWeight: '800', marginTop: 13, marginBottom: 8 },
  heroDescription: { color: C.muted, fontSize: 13, lineHeight: 21 },
  addressCard: { padding: 15, borderRadius: 15, backgroundColor: C.panel, marginTop: 20, marginBottom: 12 },
  smallLabel: { color: C.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  addressText: { color: C.text, fontSize: 16, fontWeight: '700', marginTop: 8 },
  mutedSmall: { color: C.muted, fontSize: 11, lineHeight: 17, marginTop: 5 },
  primaryButton: { minHeight: 50, backgroundColor: C.blue, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, marginTop: 10 },
  primaryButtonText: { color: '#FFF', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  disabledButton: { opacity: 0.45 },
  smallButton: { minHeight: 38, paddingHorizontal: 11, borderRadius: 11, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { color: C.text, fontSize: 11, fontWeight: '800' },
  smallButtonAccent: { backgroundColor: C.blue, borderColor: C.blue },
  smallButtonAccentText: { color: '#FFF' },
  smallButtonDanger: { borderColor: '#79404A', backgroundColor: '#351D28' },
  smallButtonDangerText: { color: '#FF929C' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 27, marginBottom: 13 },
  sectionTitle: { color: C.text, fontSize: 19, fontWeight: '800' },
  centerLoading: { alignItems: 'center', padding: 30, gap: 10 },
  profileCard: { backgroundColor: C.card, borderRadius: 18, padding: 13, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  profileCardSelected: { borderColor: C.blue },
  profileMain: { minHeight: 78, flexDirection: 'row', alignItems: 'center' },
  profileIcon: { width: 44, height: 44, backgroundColor: C.panel, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  profileIconText: { fontSize: 24, color: C.blue },
  profileCopy: { flex: 1 },
  profileUrl: { color: C.muted, fontSize: 10, marginTop: 5 },
  savedStatus: { color: C.green, fontSize: 9, fontWeight: '800', marginTop: 6, letterSpacing: 0.5 },
  profileManualStatus: { color: C.amber, fontSize: 9, fontWeight: '800', marginTop: 6 },
  profileActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 7, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.border },
  sectionHeaderSpacer: { flex: 1 },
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
