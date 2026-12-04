import { Linking, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { DRIVER_API_ENDPOINTS } from '../config/api';
import { driverApiRequest } from './apiClient';

export interface PreparedProfileImage {
  uri: string;
  base64DataUri: string;
  width: number;
  height: number;
  estimatedBytes: number;
  mimeType: 'image/jpeg';
}

export interface UploadSignatureResponse {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId?: string;
  uploadUrl: string;
}

export interface DriverProfileImageResult {
  id: string;
  profileImage: string | null;
  avatarUrl: string | null;
  profileImagePublicId: string | null;
}

export type ImagePickResult =
  | { ok: true; image: PreparedProfileImage }
  | { ok: false; cancelled?: boolean; permissionDenied?: boolean; canAskAgain?: boolean; error?: string };

const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024; // 15MB raw limit before compression
const MAX_COMPRESSED_BYTES = 5 * 1024 * 1024; // 5MB compressed upload limit
const TARGET_MAX_DIMENSION = 800;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export function isSupportedImageAsset(asset: { mimeType?: string | null; uri: string; fileName?: string | null }): boolean {
  if (asset.mimeType) {
    const normalized = asset.mimeType.toLowerCase().split(';')[0].trim();
    if (ALLOWED_MIME_TYPES.has(normalized)) return true;
    if (normalized.startsWith('image/')) return false;
  }
  const source = (asset.fileName || asset.uri || '').split('?')[0].toLowerCase();
  const ext = source.includes('.') ? source.split('.').pop() || '' : '';
  return ALLOWED_EXTENSIONS.has(ext);
}

export async function prepareProfileImageAsset(
  asset: ImagePicker.ImagePickerAsset
): Promise<PreparedProfileImage> {
  if (!isSupportedImageAsset(asset)) {
    throw new Error('Unsupported image format. Please choose a JPEG, PNG, or WebP photo.');
  }

  if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_RAW_FILE_BYTES) {
    throw new Error('Selected image is too large (over 15 MB). Please choose a smaller photo.');
  }

  const actions: ImageManipulator.Action[] = [];
  if (!asset.width || asset.width > TARGET_MAX_DIMENSION || (asset.height && asset.height > TARGET_MAX_DIMENSION)) {
    if (asset.height && asset.width && asset.height > asset.width) {
      actions.push({ resize: { height: TARGET_MAX_DIMENSION } });
    } else {
      actions.push({ resize: { width: TARGET_MAX_DIMENSION } });
    }
  }

  const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
    compress: 0.8,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });

  if (!manipulated.base64) {
    throw new Error('Unable to process selected image. Please try another photo.');
  }

  const estimatedBytes = Math.floor((manipulated.base64.length * 3) / 4);
  if (estimatedBytes > MAX_COMPRESSED_BYTES) {
    throw new Error('Compressed image still exceeds 5 MB. Please choose a different photo.');
  }

  return {
    uri: manipulated.uri,
    base64DataUri: `data:image/jpeg;base64,${manipulated.base64}`,
    width: manipulated.width,
    height: manipulated.height,
    estimatedBytes,
    mimeType: 'image/jpeg',
  };
}

export async function pickDriverProfileFromGallery(): Promise<ImagePickResult> {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        permissionDenied: true,
        canAskAgain: permission.canAskAgain,
        error: permission.canAskAgain
          ? 'Photo library permission is needed to select a profile picture.'
          : 'Photo library access was permanently denied. Please enable it in device Settings.',
      };
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
      exif: false,
    });

    if (result.canceled || !result.assets?.length) {
      return { ok: false, cancelled: true };
    }

    const prepared = await prepareProfileImageAsset(result.assets[0]);
    return { ok: true, image: prepared };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Could not select photo from gallery.',
    };
  }
}

export async function takeDriverProfileWithCamera(): Promise<ImagePickResult> {
  try {
    if (Platform.OS === 'web') {
      return pickDriverProfileFromGallery();
    }

    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        permissionDenied: true,
        canAskAgain: permission.canAskAgain,
        error: permission.canAskAgain
          ? 'Camera permission is needed to take a profile photo.'
          : 'Camera access was permanently denied. Please enable it in device Settings.',
      };
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
      exif: false,
    });

    if (result.canceled || !result.assets?.length) {
      return { ok: false, cancelled: true };
    }

    const prepared = await prepareProfileImageAsset(result.assets[0]);
    return { ok: true, image: prepared };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Could not capture photo with camera.',
    };
  }
}

export async function openDeviceAppSettings(): Promise<void> {
  if (typeof Linking.openSettings === 'function') {
    await Linking.openSettings().catch(() => {});
  }
}

/**
 * Uploads a prepared driver profile image to Cloudinary using backend-signed parameters
 * (with direct-upload fallback), then persists the URL + publicId in PostgreSQL.
 */
export async function uploadDriverProfileImage(
  prepared: PreparedProfileImage,
  onProgress?: (percent: number) => void
): Promise<DriverProfileImageResult> {
  onProgress?.(15);

  const sig = await driverApiRequest<UploadSignatureResponse>(
    DRIVER_API_ENDPOINTS.profileImageUploadSignature,
    { method: 'POST' }
  );

  onProgress?.(35);

  const isMockCreds =
    !sig.apiKey ||
    sig.apiKey === 'dev_key' ||
    sig.apiKey === 'dev_cloudinary_key';

  if (!isMockCreds && sig.uploadUrl) {
    try {
      const formData = new FormData();
      if (Platform.OS === 'web') {
        formData.append('file', prepared.base64DataUri);
      } else {
        formData.append('file', {
          uri: prepared.uri,
          type: prepared.mimeType,
          name: `driver_profile_${Date.now()}.jpg`,
        } as any);
      }
      formData.append('api_key', sig.apiKey);
      formData.append('timestamp', String(sig.timestamp));
      formData.append('signature', sig.signature);
      formData.append('folder', sig.folder);
      if (sig.publicId) {
        formData.append('public_id', sig.publicId);
      }

      onProgress?.(60);

      const cloudRes = await fetch(sig.uploadUrl, {
        method: 'POST',
        body: formData,
      });

      if (cloudRes.ok) {
        const cloudJson = await cloudRes.json();
        if (cloudJson?.secure_url) {
          onProgress?.(85);
          const persisted = await driverApiRequest<DriverProfileImageResult>(
            DRIVER_API_ENDPOINTS.profileImage,
            {
              method: 'PATCH',
              body: JSON.stringify({
                imageUrl: cloudJson.secure_url,
                publicId: cloudJson.public_id || sig.publicId,
              }),
            }
          );
          onProgress?.(100);
          return persisted;
        }
      }
    } catch {
      // Fall through to backend direct upload fallback
    }
  }

  onProgress?.(70);
  const directRes = await driverApiRequest<DriverProfileImageResult>(
    DRIVER_API_ENDPOINTS.profileImageUploadDirect,
    {
      method: 'POST',
      body: JSON.stringify({ imageBase64: prepared.base64DataUri }),
    }
  );
  onProgress?.(100);
  return directRes;
}

export async function removeDriverProfileImage(): Promise<DriverProfileImageResult> {
  return driverApiRequest<DriverProfileImageResult>(DRIVER_API_ENDPOINTS.profileImage, {
    method: 'DELETE',
  });
}
