import { isNativeAndroid } from './platform'

export async function isNativeBiometricAvailable(): Promise<boolean> {
  if (!isNativeAndroid()) return false
  try {
    const { NativeBiometric } = await import('@capgo/capacitor-native-biometric')
    const result = await NativeBiometric.isAvailable({ useFallback: false })
    return Boolean(result.isAvailable)
  } catch {
    return false
  }
}

export async function verifyNativeBiometric(
  reason = 'Unlock Sanchay with your fingerprint or face',
): Promise<boolean> {
  if (!isNativeAndroid()) return false
  try {
    const { NativeBiometric } = await import('@capgo/capacitor-native-biometric')
    await NativeBiometric.verifyIdentity({
      reason,
      title: 'Unlock Sanchay',
      subtitle: 'Verify your identity',
      negativeButtonText: 'Use PIN',
      maxAttempts: 3,
    })
    return true
  } catch {
    return false
  }
}
