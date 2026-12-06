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
const PROFILES_KEY = 'routerManager.routerProfiles.v2';
const ACTIVE_PROFILE_KEY = 'routerManager.activeRouterProfile.v2';

// V1.1 keys are retained for a one-time, non-destructive profile migration.
const LEGACY_ADDRESS_KEY = 'routerManager.routerAddress';
const LEGACY_CREDENTIALS_KEY = 'routerManager.routerCredentials.biometric';
const LEGACY_CREDENTIALS_FLAG = 'routerManager.hasSavedCredentials';

const SECURE_OPTIONS = {
  requireAuthentication: true,
  authenticationPrompt: 'Unlock this router login with biometrics',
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

function makeProfileId() {
  return 'router-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function credentialKeyForProfile(profileId) {
  return 'routerManager.credentials.' + String(profileId).replace(/[^a-zA-Z0-9._-]/g, '');
}

function PrimaryButton({ title, onPress, disabled = false }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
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
  const [profilesLoaded, setProfilesLoaded] = useState(false);

  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [draftUrl, setDraftUrl] = useState(DEFAULT_URL);
  const [editingProfileId, setEditingProfileId] = useState(null);
  const [profileFormError, setProfileFormError] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [pageError, setPageError] = useState('');
  const [pageLoading, setPageLoading] = useState(false);
  const [pageTitle, setPageTitle] = useState('Router Admin');
  const [browserPageUrl, setBrowserPageUrl] = useState(DEFAULT_URL);
  const [browserKey, setBrowserKey] = useState(0);

  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [credentialMessage, setCredentialMessage] = useState('');
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [fullScreen, setFullScreen] = useState(false);

  const webViewRef = useRef(null);

  const activeProfile = profiles.find(profile => profile.id === activeProfileId) || profiles[0] || null;
  const routerUrl = activeProfile?.url || DEFAULT_URL;
  const hasSavedCredentials = Boolean(activeProfile?.hasCredentials);

  useEffect(() => {
    let active = true;

    async function restoreProfiles() {
      try {
        const [
          profilesJson,
          savedActiveId,
          legacyAddress,
          legacyCredentialsFlag,
          canUseBiometric,
          biometricHardware,
          biometricEnrolled
        ] = await Promise.all([
          AsyncStorage.getItem(PROFILES_KEY),
          AsyncStorage.getItem(ACTIVE_PROFILE_KEY),
          AsyncStorage.getItem(LEGACY_ADDRESS_KEY),
          AsyncStorage.getItem(LEGACY_CREDENTIALS_FLAG),
          SecureStore.canUseBiometricAuthentication(),
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync()
        ]);

        if (!active) return;

        let restoredProfiles = [];
        if (profilesJson) {
          try {
            const parsed = JSON.parse(profilesJson);
            if (Array.isArray(parsed)) {
              restoredProfiles = parsed
                .filter(item => item && typeof item.id === 'string' && typeof item.name === 'string')
                .map(item => {
                  const validUrl = normalizeRouterUrl(item.url);
                  return validUrl ? {
                    id: item.id,
                    name: item.name.trim() || 'My Router',
                    url: validUrl,
                    credentialKey: typeof item.credentialKey === 'string'
                      ? item.credentialKey : credentialKeyForProfile(item.id),
                    hasCredentials: Boolean(item.hasCredentials)
                  } : null;
                })
                .filter(Boolean);
            }
          } catch {
            restoredProfiles = [];
          }
        }

        // Preserve V1.1 settings and SecureStore credentials as the first profile.
        if (restoredProfiles.length === 0) {
          const migratedUrl = normalizeRouterUrl(legacyAddress || DEFAULT_URL) || DEFAULT_URL;
          restoredProfiles = [{
            id: 'router-primary',
            name: migratedUrl.includes('192.168.8.1') ? 'My Dialog Router' : 'My Router',
            url: migratedUrl,
            credentialKey: LEGACY_CREDENTIALS_KEY,
            hasCredentials: legacyCredentialsFlag === 'true'
          }];
        }

        const selectedId = restoredProfiles.some(item => item.id === savedActiveId)
          ? savedActiveId
          : restoredProfiles[0].id;

        await AsyncStorage.multiSet([
          [PROFILES_KEY, JSON.stringify(restoredProfiles)],
          [ACTIVE_PROFILE_KEY, selectedId]
        ]);

        setProfiles(restoredProfiles);
        setActiveProfileId(selectedId);
        setBiometricAvailable(Boolean(canUseBiometric && biometricHardware && biometricEnrolled));
      } catch {
        if (active) {
          const fallback = [{
            id: 'router-primary',
            name: 'My Router',
            url: DEFAULT_URL,
            credentialKey: LEGACY_CREDENTIALS_KEY,
            hasCredentials: false
          }];
          setProfiles(fallback);
          setActiveProfileId(fallback[0].id);
          setBiometricAvailable(false);
        }
      } finally {
        if (active) setProfilesLoaded(true);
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

      if (screen === 'settings' || screen === 'profiles' || screen === 'profileEditor') {
        setScreen(screen === 'profileEditor' ? 'profiles' : 'home');
        return true;
      }

      return false;
    });

    return () => subscription.remove();
  }, [screen, fullScreen]);

  async function persistProfiles(nextProfiles, nextActiveId = activeProfileId) {
    await AsyncStorage.multiSet([
      [PROFILES_KEY, JSON.stringify(nextProfiles)],
      [ACTIVE_PROFILE_KEY, nextActiveId]
    ]);
    setProfiles(nextProfiles);
    setActiveProfileId(nextActiveId);
  }

  function openRouter() {
    if (!activeProfile) return;
    setPageError('');
    setCredentialMessage('');
    setPageLoading(true);
    setPageTitle(activeProfile.name + ' Admin');
    setBrowserPageUrl(activeProfile.url);
    setZoomLevel(1);
    setFullScreen(false);
    setBrowserKey(value => value + 1);
    setScreen('browser');
  }

  function openProfiles() {
    setProfileFormError('');
    setScreen('profiles');
  }

  function beginAddProfile() {
    setEditingProfileId(null);
    setProfileNameDraft('');
    setDraftUrl('http://192.168.1.1');
    setProfileFormError('');
    setScreen('profileEditor');
  }

  function beginEditProfile(profile) {
    setEditingProfileId(profile.id);
    setProfileNameDraft(profile.name);
    setDraftUrl(profile.url);
    setProfileFormError('');
    setScreen('profileEditor');
  }

  async function saveRouterProfile() {
    const name = profileNameDraft.trim();
    const validUrl = normalizeRouterUrl(draftUrl);

    if (!name) {
      setProfileFormError('Enter a name for this router.');
      return;
    }
    if (!validUrl) {
      setProfileFormError('Enter a private local router address, such as 192.168.1.1.');
      return;
    }

    const duplicate = profiles.find(item =>
      item.id !== editingProfileId && item.url.toLowerCase() === validUrl.toLowerCase()
    );
    if (duplicate) {
      setProfileFormError('This router address is already saved. Select it from your router list.');
      return;
    }

    try {
      let nextProfiles;
      let selectedId = activeProfileId;

      if (editingProfileId) {
        nextProfiles = profiles.map(item => item.id === editingProfileId
          ? { ...item, name, url: validUrl }
          : item
        );
        selectedId = editingProfileId;
      } else {
        const id = makeProfileId();
        const nextProfile = {
          id,
          name,
          url: validUrl,
          credentialKey: credentialKeyForProfile(id),
          hasCredentials: false
        };
        nextProfiles = [...profiles, nextProfile];
        selectedId = id;
      }

      await persistProfiles(nextProfiles, selectedId);
      setProfileFormError('');
      setFormError('');
      setUsername('');
      setPassword('');
      setCredentialMessage('');
      setScreen('profiles');
    } catch {
      setProfileFormError('Could not save this router profile on the device.');
    }
  }

  async function selectProfile(profile) {
    try {
      await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
      setActiveProfileId(profile.id);
      setUsername('');
      setPassword('');
      setFormError('');
      setCredentialMessage('');
      setPageError('');
      setScreen('home');
    } catch {
      setProfileFormError('Could not switch the active router.');
    }
  }

  async function removeProfile(profile) {
    if (profiles.length <= 1) {
      setProfileFormError('Keep at least one router profile. You can edit it instead.');
      return;
    }

    try {
      setProfileFormError('');
      if (profile.hasCredentials) {
        await SecureStore.deleteItemAsync(profile.credentialKey, SECURE_OPTIONS);
      }

      const nextProfiles = profiles.filter(item => item.id !== profile.id);
      const nextActiveId = profile.id === activeProfileId
        ? nextProfiles[0].id : activeProfileId;

      await persistProfiles(nextProfiles, nextActiveId);
      setCredentialMessage('Router profile removed from this device.');
    } catch {
      setProfileFormError('Profile was not removed. Complete biometric confirmation and try again.');
    }
  }

  function goToSettings() {
    setFormError('');
    setCredentialMessage('');
    setUsername('');
    setPassword('');
    setScreen('settings');
  }

  async function refreshBiometricAvailability() {
    try {
      const [canUse, hardware, enrolled] = await Promise.all([
        SecureStore.canUseBiometricAuthentication(),
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync()
      ]);
      setBiometricAvailable(Boolean(canUse && hardware && enrolled));
      return Boolean(canUse && hardware && enrolled);
    } catch {
      setBiometricAvailable(false);
      return false;
    }
  }

  async function saveRouterCredentials() {
    if (!activeProfile) return;
    const cleanUsername = username.trim();

    if (!cleanUsername || !password) {
      setFormError('Enter both the router username and password.');
      return;
    }

    try {
      setCredentialBusy(true);
      setFormError('');

      const available = await refreshBiometricAvailability();
      if (!available) {
        setFormError('Set up a fingerprint or face unlock in Android Settings first.');
        return;
      }

      await SecureStore.setItemAsync(
        activeProfile.credentialKey,
        JSON.stringify({ username: cleanUsername, password }),
        {
          requireAuthentication: true,
          authenticationPrompt: 'Protect ' + activeProfile.name + ' login with biometrics'
        }
      );

      const nextProfiles = profiles.map(item => item.id === activeProfile.id
        ? { ...item, hasCredentials: true }
        : item
      );
      await persistProfiles(nextProfiles);
      await AsyncStorage.setItem(LEGACY_CREDENTIALS_FLAG, 'true').catch(() => {});

      setUsername('');
      setPassword('');
      setCredentialMessage(activeProfile.name + ' login saved in device-secure storage.');
    } catch {
      setFormError('Credentials were not saved. Confirm the biometric prompt and try again.');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function removeRouterCredentials() {
    if (!activeProfile) return;

    try {
      setCredentialBusy(true);
      await SecureStore.deleteItemAsync(activeProfile.credentialKey, SECURE_OPTIONS);

      const nextProfiles = profiles.map(item => item.id === activeProfile.id
        ? { ...item, hasCredentials: false }
        : item
      );
      await persistProfiles(nextProfiles);
      if (activeProfile.credentialKey === LEGACY_CREDENTIALS_KEY) {
        await AsyncStorage.removeItem(LEGACY_CREDENTIALS_FLAG);
      }
      setCredentialMessage('Saved login removed for ' + activeProfile.name + '.');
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
    if (!activeProfile || !activeProfile.hasCredentials) {
      setCredentialMessage('Save login details for this router in Settings first.');
      return;
    }

    let credentials = null;
    try {
      const activeUrl = new URL(browserPageUrl);
      const routerHost = new URL(activeProfile.url).hostname;

      if (!isPrivateOrLocalHost(activeUrl.hostname) || activeUrl.hostname !== routerHost) {
        setCredentialMessage('Open this router’s own login page before filling credentials.');
        return;
      }

      setCredentialBusy(true);
      setCredentialMessage('');

      const raw = await SecureStore.getItemAsync(activeProfile.credentialKey, {
        ...SECURE_OPTIONS,
        authenticationPrompt: 'Unlock ' + activeProfile.name + ' login'
      });

      if (!raw) {
        const nextProfiles = profiles.map(item => item.id === activeProfile.id
          ? { ...item, hasCredentials: false }
          : item
        );
        await persistProfiles(nextProfiles);
        setCredentialBusy(false);
        setCredentialMessage('Saved login is unavailable. Save it again in Settings.');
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
                message: 'Login filled for ' + ${JSON.stringify(activeProfile.name)} + '. Check the fields and tap Login.' })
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
    } catch {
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
    webViewRef.current?.reload();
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
      // Ignore unrelated messages from router admin pages.
    }
  }

  if (!profilesLoaded) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar backgroundColor={C.bg} barStyle="light-content" />
        <View style={styles.centerState}>
          <ActivityIndicator color={C.blue} size="large" />
          <Text style={styles.infoText}>Loading router profiles…</Text>
        </View>
      </SafeAreaView>
    );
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
              <Text style={styles.brandSubtitle}>UNIVERSAL LOCAL ROUTER CONTROL</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Settings"
              style={styles.settingsButton} onPress={goToSettings}>
              <Text style={styles.settingsGlyph}>⚙</Text>
            </Pressable>
          </View>

          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>ACTIVE ROUTER</Text>
            <Text style={styles.heroTitle}>{activeProfile?.name || 'My Router'}</Text>
            <Text style={styles.heroDescription}>
              Manage your own router through its local administration page.
            </Text>
            <View style={styles.addressCard}>
              <Text style={styles.smallLabel}>LOCAL ADMIN ADDRESS</Text>
              <Text selectable style={styles.addressText}>{routerUrl}</Text>
              <Text style={styles.profileMeta}>
                {hasSavedCredentials ? '🔐 Biometric login saved' : 'Manual router login'}
              </Text>
            </View>
            <PrimaryButton title="Open Router Admin  →" onPress={openRouter} />
          </View>

          <Text style={styles.sectionTitle}>Your routers</Text>
          {profiles.map(profile => (
            <View key={profile.id} style={[
              styles.profileCard,
              profile.id === activeProfile?.id && styles.profileCardActive
            ]}>
              <Pressable style={styles.profileMain} onPress={() => selectProfile(profile)}>
                <View style={styles.routerIcon}><Text style={styles.routerIconText}>⌁</Text></View>
                <View style={styles.profileCopy}>
                  <Text style={styles.profileName}>{profile.name}</Text>
                  <Text style={styles.profileAddress}>{profile.url}</Text>
                  <Text style={styles.profileMeta}>
                    {profile.hasCredentials ? '🔐 Saved biometric login' : 'Login not saved'}
                  </Text>
                </View>
                {profile.id === activeProfile?.id
                  ? <Text style={styles.activeLabel}>ACTIVE</Text>
                  : <Text style={styles.chevron}>›</Text>}
              </Pressable>
              <View style={styles.profileActions}>
                <SmallButton title="Use Router" onPress={() => selectProfile(profile)} accent={profile.id !== activeProfile?.id} disabled={profile.id === activeProfile?.id} />
                <SmallButton title="Edit" onPress={() => beginEditProfile(profile)} />
              </View>
            </View>
          ))}

          <PrimaryButton title="+  Add Another Router" onPress={beginAddProfile} />
          <Text style={styles.sectionTitle}>Quick access</Text>
          <Pressable style={styles.actionCard} onPress={openRouter}>
            <Text style={styles.actionIcon}>🌐</Text>
            <View style={styles.actionCopy}>
              <Text style={styles.actionTitle}>Router Login</Text>
              <Text style={styles.actionDescription}>Open {activeProfile?.name || 'your router'} admin page</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable style={styles.actionCard} onPress={goToSettings}>
            <Text style={styles.actionIcon}>🔐</Text>
            <View style={styles.actionCopy}>
              <Text style={styles.actionTitle}>Secure Login Settings</Text>
              <Text style={styles.actionDescription}>Manage this router's saved credentials</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Universal router support</Text>
            <Text style={styles.infoText}>Add different private router addresses and keep separate profiles for each router.</Text>
            <Text style={styles.infoText}>Router-specific features such as Wi-Fi controls and device lists depend on the router model and its supported local interface.</Text>
          </View>
          <Text style={styles.footer}>ROUTER MANAGER • VERSION 2.0.0</Text>
        </ScrollView>
      )}

      {screen === 'profiles' && (
        <ScrollView contentContainerStyle={styles.content}>
          <Pressable style={styles.backButton} onPress={() => setScreen('home')}>
            <Text style={styles.backText}>‹  BACK</Text>
          </Pressable>
          <Text style={styles.pageHeading}>Your Routers</Text>
          <Text style={styles.pageDescription}>Each router has its own local address and optional biometric-protected login.</Text>

          {profiles.map(profile => (
            <View key={profile.id} style={styles.profileCard}>
              <View style={styles.profileMain}>
                <View style={styles.routerIcon}><Text style={styles.routerIconText}>⌁</Text></View>
                <View style={styles.profileCopy}>
                  <Text style={styles.profileName}>{profile.name}</Text>
                  <Text style={styles.profileAddress}>{profile.url}</Text>
                  <Text style={styles.profileMeta}>{profile.hasCredentials ? 'Biometric login saved' : 'No saved login'}</Text>
                </View>
              </View>
              <View style={styles.profileActions}>
                <SmallButton title="Use" onPress={() => selectProfile(profile)} accent={profile.id !== activeProfile?.id} disabled={profile.id === activeProfile?.id} />
                <SmallButton title="Edit" onPress={() => beginEditProfile(profile)} />
                <SmallButton title="Remove" onPress={() => removeProfile(profile)} danger disabled={profiles.length <= 1} />
              </View>
            </View>
          ))}

          {!!profileFormError && <Text style={styles.errorText}>{profileFormError}</Text>}
          <PrimaryButton title="+  Add Router Profile" onPress={beginAddProfile} />
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Profile privacy</Text>
            <Text style={styles.infoText}>Router names and local addresses are stored on this phone.</Text>
            <Text style={styles.infoText}>Usernames and passwords are kept separately in device-secure storage and are never written to profile metadata.</Text>
          </View>
        </ScrollView>
      )}

      {screen === 'profileEditor' && (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable style={styles.backButton} onPress={() => setScreen('profiles')}>
            <Text style={styles.backText}>‹  BACK TO ROUTERS</Text>
          </Pressable>
          <Text style={styles.pageHeading}>{editingProfileId ? 'Edit Router' : 'Add Router'}</Text>
          <Text style={styles.pageDescription}>Enter the local administration address of a router you own or are authorized to manage.</Text>

          <View style={styles.infoCard}>
            <Text style={styles.smallLabel}>ROUTER NAME</Text>
            <TextInput accessibilityLabel="Router name" value={profileNameDraft}
              onChangeText={setProfileNameDraft} style={styles.input}
              placeholder="Example: Home Router" placeholderTextColor={C.muted}
              autoCapitalize="words" autoCorrect={false} />

            <Text style={[styles.smallLabel, { marginTop: 18 }]}>ROUTER ADMIN ADDRESS</Text>
            <TextInput accessibilityLabel="Router admin address" value={draftUrl}
              onChangeText={setDraftUrl} style={styles.input}
              placeholder="192.168.1.1" placeholderTextColor={C.muted}
              autoCapitalize="none" autoCorrect={false} keyboardType="url" />

            {!!profileFormError && <Text style={styles.errorText}>{profileFormError}</Text>}
            <PrimaryButton title={editingProfileId ? 'Save Router Changes' : 'Add Router Profile'} onPress={saveRouterProfile} />
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Supported address types</Text>
            <Text style={styles.infoText}>Private local IPv4 addresses such as 192.168.1.1, 192.168.8.1, 10.0.0.1 and 172.16–172.31.x.x are accepted.</Text>
            <Text style={styles.infoText}>Local hostnames ending in .local are supported. Public internet websites are not accepted as router admin profiles.</Text>
          </View>
        </ScrollView>
      )}

      {screen === 'settings' && (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable style={styles.backButton} onPress={() => setScreen('home')}>
            <Text style={styles.backText}>‹  BACK</Text>
          </Pressable>
          <Text style={styles.pageHeading}>Settings</Text>
          <Text style={styles.pageDescription}>Secure login for {activeProfile?.name || 'your router'}.</Text>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Active router</Text>
            <Text style={styles.profileName}>{activeProfile?.name}</Text>
            <Text style={styles.profileAddress}>{routerUrl}</Text>
            <PrimaryButton title="Manage Router Profiles" onPress={openProfiles} />
          </View>

          <View style={styles.infoCard}>
            <View style={styles.sectionHeadingRow}>
              <Text style={styles.infoTitle}>Fingerprint Login</Text>
              <Text style={styles.biometricGlyph}>◉</Text>
            </View>
            <Text style={styles.infoText}>
              Save separate router credentials on this phone. Fingerprint or another enrolled biometric unlocks only the credentials for the selected router.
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
              <SmallButton title="Remove Saved Login" onPress={removeRouterCredentials} disabled={credentialBusy} danger />
            )}

            {!!formError && <Text style={styles.errorText}>{formError}</Text>}
            {!!credentialMessage && <Text style={styles.successText}>{credentialMessage}</Text>}
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Privacy and security</Text>
            <Text style={styles.infoText}>Router names and addresses are stored locally on this device.</Text>
            <Text style={styles.infoText}>Each router's credentials are stored under a separate Android Keystore-backed SecureStore key with biometric access required.</Text>
            <Text style={styles.infoText}>Credentials are never uploaded to GitHub or a cloud service.</Text>
            <Text style={styles.infoText}>The fingerprint unlocks saved login details; the router still verifies its own username and password.</Text>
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
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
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
  heroTitle: { color: C.text, fontSize: 26, fontWeight: '800', marginTop: 13, marginBottom: 8 },
  heroDescription: { color: C.muted, fontSize: 14, lineHeight: 22 },
  addressCard: { padding: 15, borderRadius: 15, backgroundColor: C.panel, marginTop: 20, marginBottom: 12 },
  smallLabel: { color: C.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  addressText: { color: C.text, fontSize: 17, fontWeight: '700', marginTop: 8 },
  profileMeta: { color: C.muted, fontSize: 10, marginTop: 7 },
  primaryButton: { minHeight: 50, backgroundColor: C.blue, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, marginTop: 10 },
  primaryButtonText: { color: '#FFF', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  disabledButton: { opacity: 0.45 },
  smallButton: { minHeight: 40, minWidth: 64, paddingHorizontal: 11, borderRadius: 11, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { color: C.text, fontSize: 11, fontWeight: '800' },
  smallButtonAccent: { backgroundColor: C.blue, borderColor: C.blue },
  smallButtonAccentText: { color: '#FFF' },
  smallButtonDanger: { borderColor: '#703A45' },
  smallButtonDangerText: { color: '#FF929C' },
  sectionTitle: { color: C.text, fontSize: 19, fontWeight: '800', marginTop: 27, marginBottom: 13 },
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
  backButton: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  backText: { color: C.blue, fontSize: 14, fontWeight: '800' },
  pageHeading: { color: C.text, fontSize: 30, fontWeight: '900', marginTop: 15 },
  pageDescription: { color: C.muted, marginTop: 7, lineHeight: 22 },
  profileCard: { backgroundColor: C.card, borderRadius: 18, padding: 15, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  profileCardActive: { borderColor: C.blue },
  profileMain: { flexDirection: 'row', alignItems: 'center' },
  routerIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: C.panel, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  routerIconText: { color: C.blue, fontSize: 24, fontWeight: 'bold' },
  profileCopy: { flex: 1 },
  profileName: { color: C.text, fontSize: 14, fontWeight: '800' },
  profileAddress: { color: C.muted, fontSize: 11, marginTop: 4 },
  activeLabel: { color: C.green, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  profileActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 13 },
  input: { minHeight: 50, borderRadius: 13, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, color: C.text, paddingHorizontal: 14, marginTop: 10, fontSize: 15 },
  footer: { color: C.muted, textAlign: 'center', fontSize: 9, letterSpacing: 1, marginTop: 27 },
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
