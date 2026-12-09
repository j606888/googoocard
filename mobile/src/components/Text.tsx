// 英數字用 Poppins（跟網頁同一套），中文沒有字形會自動落回系統字。
// 字型檔由 app.json 的 expo-font 外掛包進 App，粗細直接用 fontWeight。
import { Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';

export const FONT_FAMILY = 'Poppins';

export function Text({ style, ...props }: TextProps) {
  return <RNText {...props} style={[{ fontFamily: FONT_FAMILY }, style]} />;
}

export function TextInput({ style, ...props }: TextInputProps) {
  return <RNTextInput {...props} style={[{ fontFamily: FONT_FAMILY }, style]} />;
}
