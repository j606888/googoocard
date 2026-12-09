// 登入：版面跟網頁手機版一樣（src/app/(auth)/AuthScaffold.tsx ＋ (auth)/login/page.tsx）——
// 深綠頁首放標題與揮手的奇異鳥，白色面板往上蓋住一點；先社群登入，再 Email／密碼
import { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Eye, EyeOff } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { API_URL, CONTACT_EMAIL } from '../lib/config';
import { type LoginError, signIn, signInWithApple, signInWithGoogle } from '../lib/session';
import { colors } from '../theme';
import { Text, TextInput } from '../components/Text';

// 文案跟網頁登入頁同一套；錯誤顯示在它對應的那一欄底下
const MESSAGES: Record<LoginError, { field: 'email' | 'password'; text: string }> = {
  EMAIL_NOT_FOUND: { field: 'email', text: '這個電子郵件還沒註冊。' },
  INVALID_PASSWORD: { field: 'password', text: '密碼不正確，再試一次或按「忘記密碼？」' },
  SOCIAL_ONLY: { field: 'password', text: '這個帳號是用 Google 或 Apple 註冊的，請用上方按鈕登入' },
  RATE_LIMITED: { field: 'password', text: '嘗試太多次了，請 15 分鐘後再試' },
  NETWORK: { field: 'password', text: '連不上伺服器，請檢查網路' },
  UNKNOWN: { field: 'password', text: '發生錯誤，請再試一次' },
};

const forgotPasswordUrl = (email: string) =>
  `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Googoocard 忘記密碼')}&body=${encodeURIComponent(
    `我的帳號（電子郵件）：${email.trim()}\n請幫我重設密碼，謝謝！`,
  )}`;

const open = (url: string) => void Linking.openURL(url).catch(() => {});

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<'email' | 'password' | null>(null);
  const [error, setError] = useState<{ field: 'email' | 'password'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (loading) return;
    if (!email.trim()) return setError({ field: 'email', text: '請輸入電子郵件' });
    if (!password) return setError({ field: 'password', text: '請輸入密碼' });
    setLoading(true);
    const result = await signIn(email.trim(), password);
    setError(result ? MESSAGES[result] : null);
    setLoading(false);
  };

  const social = async (fn: typeof signInWithApple) => {
    if (loading) return;
    setLoading(true);
    const result = await fn();
    setError(result === 'CANCELED' || !result ? null : MESSAGES[result]);
    setLoading(false);
  };

  const inputStyle = (field: 'email' | 'password') => [
    styles.inputWrap,
    focused === field && styles.inputFocused,
    error?.field === field && styles.inputError,
  ];

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']}>
        <View style={styles.hero}>
          <View style={styles.heroCircle} />
          <Image source={require('../../assets/kiwi/kiwi-wave.png')} style={styles.kiwi} resizeMode="contain" />
          <View style={styles.heroText}>
            <Text style={styles.heroTitle}>歡迎回來</Text>
            <Text style={styles.heroSub}>登入你的教室，繼續今天的課</Text>
          </View>
        </View>
      </SafeAreaView>
      <KeyboardAvoidingView behavior="padding" style={styles.panel}>
        <ScrollView contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE}
            cornerRadius={14}
            style={styles.appleButton}
            onPress={() => social(signInWithApple)}
          />
          <Pressable style={({ pressed }) => [styles.googleButton, pressed && styles.pressed]} onPress={() => social(signInWithGoogle)}>
            <Text style={styles.googleG}>G</Text>
            <Text style={styles.googleText}>使用 Google 繼續</Text>
          </Pressable>

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>或</Text>
            <View style={styles.dividerLine} />
          </View>

          <Text style={styles.label}>電子郵件</Text>
          <View style={inputStyle('email')}>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                if (error?.field === 'email') setError(null);
              }}
              onFocus={() => setFocused('email')}
              onBlur={() => setFocused(null)}
              placeholder="you@example.com"
              placeholderTextColor={colors.iconMuted}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              returnKeyType="next"
            />
          </View>
          {error?.field === 'email' && (
            <Text style={styles.error}>
              {error.text}
              {error === MESSAGES.EMAIL_NOT_FOUND && (
                <Text style={styles.errorLink} onPress={() => open(`${API_URL}/signup`)}>
                  用它建立帳號
                </Text>
              )}
            </Text>
          )}

          <View style={styles.labelRow}>
            <Text style={styles.label}>密碼</Text>
            <Text style={styles.forgot} onPress={() => open(forgotPasswordUrl(email))} suppressHighlighting>
              忘記密碼？
            </Text>
          </View>
          <View style={inputStyle('password')}>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                if (error?.field === 'password') setError(null);
              }}
              onFocus={() => setFocused('password')}
              onBlur={() => setFocused(null)}
              secureTextEntry={!showPassword}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
            />
            <Pressable
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? '隱藏密碼' : '顯示密碼'}
            >
              {showPassword ? <EyeOff color={colors.textMuted} size={20} /> : <Eye color={colors.textMuted} size={20} />}
            </Pressable>
          </View>
          {error?.field === 'password' && <Text style={styles.error}>{error.text}</Text>}

          <Pressable
            style={({ pressed }) => [styles.button, (pressed || loading) && styles.pressed]}
            onPress={submit}
            disabled={loading}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>登入</Text>}
          </Pressable>
          <Text style={styles.signup}>
            還沒有帳號？{' '}
            <Text style={styles.signupLink} onPress={() => open(`${API_URL}/signup`)}>
              建立帳號
            </Text>
          </Text>

          <View style={styles.links}>
            <Text style={styles.link} onPress={() => open(`${API_URL}/privacy`)}>
              隱私權政策
            </Text>
            <Text style={styles.link} onPress={() => open(`${API_URL}/terms`)}>
              服務條款
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primaryDeep },
  hero: { height: 176, overflow: 'hidden' },
  heroCircle: {
    position: 'absolute',
    right: -40,
    top: -32,
    width: 192,
    height: 192,
    borderRadius: 96,
    backgroundColor: colors.primarySoft,
  },
  // 網頁用的是左右翻轉的揮手奇異鳥（面向標題）
  kiwi: { position: 'absolute', right: 12, top: 36, width: 112, height: 102, transform: [{ scaleX: -1 }] },
  heroText: { position: 'absolute', left: 24, bottom: 44, gap: 4 },
  heroTitle: { color: '#fff', fontSize: 28, fontWeight: '900' },
  heroSub: { color: colors.primarySoft, fontSize: 14 },
  panel: {
    flex: 1,
    marginTop: -24,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  panelContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 24 },
  appleButton: { height: 48, marginBottom: 12 },
  googleButton: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  googleG: { fontSize: 18, fontWeight: '700', color: '#4285F4' },
  googleText: { fontSize: 17, fontWeight: '500', color: '#1F1F1F' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 20 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { fontSize: 13, color: colors.textMuted },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  label: { fontSize: 14, fontWeight: '500', color: colors.text, marginBottom: 6 },
  forgot: { fontSize: 13, fontWeight: '600', color: colors.primaryDeep, marginBottom: 6 },
  inputWrap: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
  },
  inputFocused: { borderColor: colors.primaryDark },
  inputError: { borderColor: colors.danger },
  input: { flex: 1, height: '100%', fontSize: 16, color: colors.text },
  error: { marginTop: 6, fontSize: 13, color: colors.dangerDark },
  errorLink: { fontWeight: '700', color: colors.primaryDeep, textDecorationLine: 'underline' },
  button: {
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.primaryDeep,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 28,
  },
  pressed: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  signup: { marginTop: 12, fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  signupLink: { fontWeight: '700', color: colors.primaryDeep },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: 'auto', paddingTop: 24 },
  link: { fontSize: 12, color: colors.textMuted },
});
