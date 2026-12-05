module.exports = ({ config }) => {
  const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  return {
    ...config,
    android: {
      ...(config.android || {}),
      ...(googleMapsApiKey
        ? {
            config: {
              googleMaps: {
                apiKey: googleMapsApiKey,
              },
            },
          }
        : {}),
    },
    extra: {
      ...(config.extra || {}),
      eas: {
        projectId: '0abf591f-dbd5-405e-8929-d657b92a1b8e',
        ...(config.extra?.eas || {}),
      },
    },
  };
};
