import React, { memo, useEffect, useMemo, useState } from 'react';
import { Image, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { User } from 'lucide-react-native';
import { theme } from '../theme';

export interface DriverAvatarProps {
  uri?: string | null;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Optimizes Cloudinary avatar URLs with automatic format/quality and face-centered crop
 * to avoid downloading oversized originals on mobile devices.
 */
export function optimizeCloudinaryAvatarUrl(rawUri?: string | null, size = 48): string | null {
  const trimmed = (rawUri || '').trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;

  if (trimmed.includes('res.cloudinary.com') && trimmed.includes('/image/upload/')) {
    const marker = '/image/upload/';
    const idx = trimmed.indexOf(marker);
    const after = trimmed.slice(idx + marker.length);
    // Only inject transforms if not already present (i.e. starts with v1234/ or folder/)
    if (/^(v\d+\/|kings-taxi\/)/.test(after)) {
      const targetPx = Math.min(400, Math.max(80, Math.round(size * 2)));
      return `${trimmed.slice(0, idx + marker.length)}f_auto,q_auto,w_${targetPx},h_${targetPx},c_fill,g_face/${after}`;
    }
  }

  return trimmed;
}

export const DriverAvatar = memo(function DriverAvatar({
  uri,
  size = 48,
  style,
}: DriverAvatarProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [uri]);

  const optimizedUri = useMemo(() => optimizeCloudinaryAvatarUrl(uri, size), [uri, size]);
  const radius = size / 2;

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: radius,
        },
        style,
      ]}
    >
      {optimizedUri && !hasError ? (
        <Image
          source={{ uri: optimizedUri }}
          style={{ width: size, height: size, borderRadius: radius }}
          resizeMode="cover"
          onError={() => setHasError(true)}
        />
      ) : (
        <User size={Math.round(size * 0.52)} color={theme.colors.textMuted} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: theme.colors.borderGold,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
