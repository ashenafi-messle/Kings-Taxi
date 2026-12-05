import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Camera,
  Car,
  ChevronRight,
  FileBadge,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Info,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react-native';
import { CardShadow, Colors, Radius, Spacing } from '../../src/theme/tokens';
import { useDriverStore } from '../../src/store/useDriverStore';
import { DriverLanguage } from '../../src/types/driver.types';
import { StatusPill } from '../../src/components/StatusPill';
import { ConfirmModal } from '../../src/components/ConfirmModal';
import {
  openDeviceAppSettings,
  pickDriverProfileFromGallery,
  PreparedProfileImage,
  removeDriverProfileImage,
  takeDriverProfileWithCamera,
  uploadDriverProfileImage,
} from '../../src/services/driverProfileService';

const LANGUAGES: Array<{ code: DriverLanguage; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'am', label: 'አማርኛ (Amharic)' },
  { code: 'om', label: 'Afaan Oromoo' },
  { code: 'ti', label: 'ትግርኛ (Tigrigna)' },
];

export default function DriverProfileScreen() {
  const profile = useDriverStore((s) => s.profile);
  const language = useDriverStore((s) => s.language);
  const setLanguage = useDriverStore((s) => s.setLanguage);
  const pushAlertsEnabled = useDriverStore((s) => s.pushAlertsEnabled);
  const togglePushAlerts = useDriverStore((s) => s.togglePushAlerts);
  const soundAlertsEnabled = useDriverStore((s) => s.soundAlertsEnabled);
  const toggleSoundAlerts = useDriverStore((s) => s.toggleSoundAlerts);
  const logout = useDriverStore((s) => s.logout);
  const updateProfileAvatar = useDriverStore((s) => s.updateProfileAvatar);

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<'SUPPORT' | 'ABOUT' | null>(null);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<PreparedProfileImage | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoSuccess, setPhotoSuccess] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profile?.avatarUrl]);

  if (!profile) return null;

  const hasValidAvatar = Boolean(profile.avatarUrl && !avatarLoadError);

  const handleOpenPhotoModal = () => {
    setPendingPhoto(null);
    setPhotoError(null);
    setPermissionBlocked(false);
    setUploadProgress(0);
    setPhotoModalOpen(true);
  };

  const handlePickGallery = async () => {
    if (isUploadingPhoto) return;
    setPhotoError(null);
    setPermissionBlocked(false);
    const res = await pickDriverProfileFromGallery();
    if (res.ok) {
      setPendingPhoto(res.image);
    } else if (!res.cancelled) {
      setPhotoError(res.error || 'Could not select image.');
      setPermissionBlocked(Boolean(res.permissionDenied && res.canAskAgain === false));
    }
  };

  const handleTakePhoto = async () => {
    if (isUploadingPhoto) return;
    setPhotoError(null);
    setPermissionBlocked(false);
    const res = await takeDriverProfileWithCamera();
    if (res.ok) {
      setPendingPhoto(res.image);
    } else if (!res.cancelled) {
      setPhotoError(res.error || 'Could not capture photo.');
      setPermissionBlocked(Boolean(res.permissionDenied && res.canAskAgain === false));
    }
  };

  const handleConfirmUpload = async () => {
    if (!pendingPhoto || isUploadingPhoto) return;
    setIsUploadingPhoto(true);
    setPhotoError(null);
    setUploadProgress(5);
    try {
      const updated = await uploadDriverProfileImage(pendingPhoto, (pct) => setUploadProgress(pct));
      updateProfileAvatar(updated.avatarUrl || updated.profileImage || null);
      setAvatarLoadError(false);
      setPendingPhoto(null);
      setPhotoModalOpen(false);
      setPhotoSuccess('Profile photo updated successfully.');
      setTimeout(() => setPhotoSuccess(null), 4000);
    } catch (err: any) {
      setPhotoError(err?.message || 'Failed to upload profile photo. Please try again.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (isUploadingPhoto) return;
    setIsUploadingPhoto(true);
    setPhotoError(null);
    try {
      await removeDriverProfileImage();
      updateProfileAvatar(null);
      setPendingPhoto(null);
      setPhotoModalOpen(false);
      setPhotoSuccess('Profile photo removed.');
      setTimeout(() => setPhotoSuccess(null), 4000);
    } catch (err: any) {
      setPhotoError(err?.message || 'Unable to remove profile photo.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Driver Header Card */}
        <View style={styles.profileCard}>
          <Pressable
            onPress={handleOpenPhotoModal}
            style={styles.avatarTouchable}
            accessibilityRole="button"
            accessibilityLabel="Update profile picture"
          >
            {hasValidAvatar ? (
              <Image
                source={{ uri: profile.avatarUrl }}
                style={styles.avatar}
                onError={() => setAvatarLoadError(true)}
              />
            ) : (
              <View style={styles.avatarFallback}>
                <User size={36} color={Colors.secondaryText} />
              </View>
            )}
            <View style={styles.avatarEditBadge}>
              <Camera size={14} color={Colors.cardWhite} />
            </View>
          </Pressable>
          <Text style={styles.avatarHintText}>Tap photo to update</Text>
          {photoSuccess ? <Text style={styles.photoSuccessText}>{photoSuccess}</Text> : null}
          <Text style={styles.name}>{profile.fullName}</Text>
          <Text style={styles.code}>
            {profile.driverCode} • {profile.city}, Ethiopia
          </Text>
          <View style={{ marginTop: 8 }}>
            <StatusPill status={profile.verificationStatus} />
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{profile.totalTrips}</Text>
              <Text style={styles.statLabel}>Trips</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{profile.rating.toFixed(2)}</Text>
              <Text style={styles.statLabel}>Rating</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{profile.acceptanceRate}%</Text>
              <Text style={styles.statLabel}>Acceptance</Text>
            </View>
          </View>
        </View>

        {/* Contact Information */}
        <View style={styles.card}>
          <Text style={styles.sectionHeading}>Contact Information</Text>
          <View style={styles.infoRow}>
            <Phone size={16} color={Colors.secondaryText} />
            <Text style={styles.infoLabel}>Phone</Text>
            <Text style={styles.infoValue}>{profile.phone}</Text>
          </View>
          <View style={styles.infoRow}>
            <Mail size={16} color={Colors.secondaryText} />
            <Text style={styles.infoLabel}>Email</Text>
            <Text style={styles.infoValue} numberOfLines={1}>
              {profile.email}
            </Text>
          </View>
        </View>

        {/* Vehicle & License Information */}
        <View style={styles.card}>
          <Text style={styles.sectionHeading}>Vehicle &amp; Commercial License</Text>
          <View style={styles.infoRow}>
            <Car size={16} color={Colors.secondaryText} />
            <Text style={styles.infoLabel}>Vehicle</Text>
            <Text style={styles.infoValue}>
              {profile.vehicle.year} {profile.vehicle.make} {profile.vehicle.model}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <ShieldCheck size={16} color={Colors.secondaryText} />
            <Text style={styles.infoLabel}>Plate</Text>
            <Text style={styles.infoValue}>{profile.vehicle.plateNumber}</Text>
          </View>
          <View style={styles.infoRow}>
            <FileBadge size={16} color={Colors.secondaryText} />
            <Text style={styles.infoLabel}>License</Text>
            <Text style={styles.infoValue}>
              {profile.license.licenseNumber} (Exp {profile.license.expiryDate})
            </Text>
          </View>
        </View>

        {/* Settings & Language */}
        <View style={styles.card}>
          <Text style={styles.sectionHeading}>Preferences &amp; Settings</Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Dispatch Push Alerts (UI)</Text>
            <Switch
              value={pushAlertsEnabled}
              onValueChange={togglePushAlerts}
              trackColor={{ false: Colors.primarySilver, true: Colors.primaryBlack }}
              thumbColor={Colors.cardWhite}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Trip Sound Cues (UI)</Text>
            <Switch
              value={soundAlertsEnabled}
              onValueChange={toggleSoundAlerts}
              trackColor={{ false: Colors.primarySilver, true: Colors.primaryBlack }}
              thumbColor={Colors.cardWhite}
            />
          </View>

          <View style={styles.langBlock}>
            <View style={styles.langHeader}>
              <Globe size={16} color={Colors.secondaryText} />
              <Text style={styles.switchLabel}>App Language</Text>
            </View>
            <View style={styles.langGrid}>
              {LANGUAGES.map((item) => {
                const active = language === item.code;
                return (
                  <Pressable
                    key={item.code}
                    onPress={() => setLanguage(item.code)}
                    style={[styles.langChip, active && styles.langChipActive]}
                  >
                    <Text style={[styles.langText, active && styles.langTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        {/* Help & About */}
        <View style={styles.card}>
          <Pressable onPress={() => setInfoModal('SUPPORT')} style={styles.menuRow}>
            <HelpCircle size={18} color={Colors.primaryBlack} />
            <Text style={styles.menuText}>Help &amp; Support</Text>
            <ChevronRight size={18} color={Colors.secondaryText} />
          </Pressable>
          <View style={styles.menuDivider} />
          <Pressable onPress={() => setInfoModal('ABOUT')} style={styles.menuRow}>
            <Info size={18} color={Colors.primaryBlack} />
            <Text style={styles.menuText}>About Kings Taxi</Text>
            <ChevronRight size={18} color={Colors.secondaryText} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => setLogoutConfirmOpen(true)}
          style={({ pressed }) => [styles.logoutBtn, pressed && { opacity: 0.9 }]}
        >
          <LogOut size={18} color={Colors.cardWhite} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </ScrollView>

      <ConfirmModal
        visible={logoutConfirmOpen}
        title="Sign Out of Driver App?"
        message="You will be signed out of this Phase 1 driver session and returned to the login screen."
        confirmLabel="Sign Out"
        destructive
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          logout();
        }}
        onCancel={() => setLogoutConfirmOpen(false)}
      />

      <Modal
        visible={infoModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInfoModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {infoModal === 'SUPPORT' ? 'Driver Help & Support' : 'About Kings Taxi Driver'}
            </Text>
            <Text style={styles.modalBody}>
              {infoModal === 'SUPPORT'
                ? 'For dispatch assistance, document verification, or account questions, contact Gondar Fleet Operations at support@kingstaxi.et.'
                : 'Kings Taxi Driver App (Phase 1 UI/UX Prototype). Designed for Ethiopian fleet partners with silver-obsidian automotive clarity.'}
            </Text>
            <Pressable onPress={() => setInfoModal(null)} style={styles.modalCloseBtn}>
              <Text style={styles.modalCloseText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal
        visible={photoModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isUploadingPhoto) setPhotoModalOpen(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Driver Profile Picture</Text>
            <Text style={styles.photoModalSub}>
              Choose a clear photo of yourself so passengers can easily recognize you at pickup.
            </Text>

            <View style={styles.previewWrap}>
              {pendingPhoto ? (
                <Image source={{ uri: pendingPhoto.uri }} style={styles.previewAvatar} />
              ) : hasValidAvatar ? (
                <Image source={{ uri: profile.avatarUrl }} style={styles.previewAvatar} />
              ) : (
                <View style={styles.previewFallback}>
                  <User size={44} color={Colors.secondaryText} />
                </View>
              )}
            </View>

            {isUploadingPhoto ? (
              <View style={styles.progressBox}>
                <ActivityIndicator size="small" color={Colors.primaryBlack} />
                <Text style={styles.progressText}>Uploading photo ({uploadProgress}%)...</Text>
              </View>
            ) : null}

            {photoError ? (
              <View style={styles.photoErrorBox}>
                <Text style={styles.photoErrorText}>{photoError}</Text>
                {permissionBlocked ? (
                  <Pressable onPress={openDeviceAppSettings} style={styles.settingsLinkBtn}>
                    <Text style={styles.settingsLinkText}>Open App Settings</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            <View style={styles.photoActionsCol}>
              <View style={styles.pickerRow}>
                <Pressable
                  onPress={handlePickGallery}
                  disabled={isUploadingPhoto}
                  style={[styles.pickerBtn, isUploadingPhoto && styles.disabledBtn]}
                >
                  <ImageIcon size={16} color={Colors.primaryBlack} />
                  <Text style={styles.pickerBtnText}>Gallery</Text>
                </Pressable>
                <Pressable
                  onPress={handleTakePhoto}
                  disabled={isUploadingPhoto}
                  style={[styles.pickerBtn, isUploadingPhoto && styles.disabledBtn]}
                >
                  <Camera size={16} color={Colors.primaryBlack} />
                  <Text style={styles.pickerBtnText}>Camera</Text>
                </Pressable>
              </View>

              {pendingPhoto ? (
                <Pressable
                  onPress={handleConfirmUpload}
                  disabled={isUploadingPhoto}
                  style={[styles.uploadConfirmBtn, isUploadingPhoto && styles.disabledBtn]}
                >
                  <Text style={styles.uploadConfirmText}>
                    {isUploadingPhoto ? 'Uploading...' : 'Update Profile Photo'}
                  </Text>
                </Pressable>
              ) : null}

              {profile.avatarUrl && !pendingPhoto ? (
                <Pressable
                  onPress={handleRemovePhoto}
                  disabled={isUploadingPhoto}
                  style={[styles.removePhotoBtn, isUploadingPhoto && styles.disabledBtn]}
                >
                  <Trash2 size={15} color="#B91C1C" />
                  <Text style={styles.removePhotoText}>Remove Current Photo</Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => {
                  if (!isUploadingPhoto) {
                    setPendingPhoto(null);
                    setPhotoModalOpen(false);
                  }
                }}
                disabled={isUploadingPhoto}
                style={styles.cancelPhotoBtn}
              >
                <Text style={styles.cancelPhotoText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.screenBg },
  content: { padding: Spacing.lg, paddingBottom: 36, gap: Spacing.md },
  profileCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: 'center',
    ...CardShadow,
  },
  avatar: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    borderColor: Colors.primarySilver,
    marginBottom: Spacing.md,
  },
  name: { fontSize: 20, fontWeight: '800', color: Colors.primaryBlack },
  code: { fontSize: 13, color: Colors.secondaryText, marginTop: 2 },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.xl,
    paddingTop: Spacing.lg,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    width: '100%',
  },
  statItem: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 17, fontWeight: '800', color: Colors.primaryBlack },
  statLabel: { fontSize: 11, color: Colors.secondaryText, marginTop: 2 },
  statDivider: { width: 1, height: 28, backgroundColor: Colors.border },
  card: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    ...CardShadow,
  },
  sectionHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.secondaryText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: Spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  infoLabel: { fontSize: 13, color: Colors.secondaryText, width: 64 },
  infoValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primaryBlack,
    textAlign: 'right',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  switchLabel: { fontSize: 14, fontWeight: '600', color: Colors.primaryBlack },
  langBlock: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  langHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: Spacing.sm,
  },
  langGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    backgroundColor: Colors.screenBg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  langChipActive: {
    backgroundColor: Colors.primaryBlack,
    borderColor: Colors.primaryBlack,
  },
  langText: { fontSize: 12, fontWeight: '700', color: Colors.primaryBlack },
  langTextActive: { color: Colors.cardWhite },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  menuText: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.primaryBlack },
  menuDivider: { height: 1, backgroundColor: Colors.border, marginVertical: 6 },
  logoutBtn: {
    backgroundColor: Colors.primaryBlack,
    borderRadius: Radius.md,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: Spacing.xs,
  },
  logoutText: { color: Colors.cardWhite, fontSize: 15, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 17, 17, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    padding: Spacing.xl,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.primaryBlack,
    marginBottom: Spacing.sm,
  },
  modalBody: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.secondaryText,
    marginBottom: Spacing.xl,
  },
  modalCloseBtn: {
    backgroundColor: Colors.primaryBlack,
    borderRadius: Radius.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalCloseText: { color: Colors.cardWhite, fontSize: 14, fontWeight: '700' },
  avatarTouchable: {
    position: 'relative',
    width: 84,
    height: 84,
    marginBottom: 6,
  },
  avatarFallback: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    borderColor: Colors.primarySilver,
    backgroundColor: Colors.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEditBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.primaryBlack,
    borderWidth: 2,
    borderColor: Colors.cardWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarHintText: {
    fontSize: 11,
    color: Colors.secondaryText,
    marginBottom: Spacing.sm,
  },
  photoSuccessText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#15803D',
    marginBottom: Spacing.sm,
  },
  photoModalSub: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.secondaryText,
    marginBottom: Spacing.md,
  },
  previewWrap: {
    alignItems: 'center',
    marginVertical: Spacing.md,
  },
  previewAvatar: {
    width: 116,
    height: 116,
    borderRadius: 58,
    borderWidth: 2,
    borderColor: Colors.primarySilver,
  },
  previewFallback: {
    width: 116,
    height: 116,
    borderRadius: 58,
    borderWidth: 2,
    borderColor: Colors.primarySilver,
    backgroundColor: Colors.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: Spacing.md,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primaryBlack,
  },
  photoErrorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
    gap: 6,
  },
  photoErrorText: {
    fontSize: 12,
    color: '#B91C1C',
  },
  settingsLinkBtn: {
    alignSelf: 'flex-start',
  },
  settingsLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primaryBlack,
    textDecorationLine: 'underline',
  },
  photoActionsCol: {
    gap: 10,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: Radius.md,
    backgroundColor: Colors.screenBg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  pickerBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primaryBlack,
  },
  uploadConfirmBtn: {
    backgroundColor: Colors.primaryBlack,
    borderRadius: Radius.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  uploadConfirmText: {
    color: Colors.cardWhite,
    fontSize: 14,
    fontWeight: '700',
  },
  removePhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  removePhotoText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#B91C1C',
  },
  cancelPhotoBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  cancelPhotoText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.secondaryText,
  },
  disabledBtn: {
    opacity: 0.55,
  },
});
