import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  CalendarCheck,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Hotel,
  MapPin,
  Navigation,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react-native';
import { theme } from '../src/theme';
import { useTranslation } from '../src/i18n';
import { markOnboardingCompleted } from '../src/utils/onboardingStorage';

interface OnboardingSlide {
  id: string;
  badge: string;
  title: string;
  description: string;
  bullets: string[];
  accentColor: string;
}

export default function OnboardingScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { t } = useTranslation('common');

  const flatListRef = useRef<FlatList<OnboardingSlide>>(null);
  const isNavigatingRef = useRef(false);
  const [currentIndex, setCurrentIndex] = useState(0);

  const slides: OnboardingSlide[] = useMemo(
    () => [
      {
        id: 'welcome',
        badge: t('onboarding.slide1Badge', 'Welcome'),
        title: t('onboarding.slide1Title', 'Welcome to Kings Taxi'),
        description: t(
          'onboarding.slide1Desc',
          'Your trusted transportation and travel companion. Book rides, explore destinations, and travel conveniently with Kings Taxi.'
        ),
        bullets: [
          t('onboarding.slide1Bullet1', 'Reliable city & airport rides in Gondar'),
          t('onboarding.slide1Bullet2', 'Verified drivers & transparent metered fares'),
        ],
        accentColor: theme.colors.primaryGold,
      },
      {
        id: 'locations',
        badge: t('onboarding.slide2Badge', 'Step 1 • Route'),
        title: t('onboarding.slide2Title', 'Choose Your Pickup & Destination'),
        description: t(
          'onboarding.slide2Desc',
          'Set where you are and where you are going in seconds before requesting a taxi.'
        ),
        bullets: [
          t('onboarding.slide2Bullet1', 'Select your pickup location using GPS or map'),
          t('onboarding.slide2Bullet2', 'Choose your destination and preview your route'),
          t('onboarding.slide2Bullet3', 'Confirm pickup, destination, and subcity'),
        ],
        accentColor: '#2563EB',
      },
      {
        id: 'request',
        badge: t('onboarding.slide3Badge', 'Step 2 • Dispatch'),
        title: t('onboarding.slide3Title', 'Request Your Ride'),
        description: t(
          'onboarding.slide3Desc',
          'Send your trip request directly to nearby eligible drivers ready to serve your subcity.'
        ),
        bullets: [
          t('onboarding.slide3Bullet1', 'Review your booking details and estimated fare'),
          t('onboarding.slide3Bullet2', 'Your request is sent to eligible available drivers'),
          t('onboarding.slide3Bullet3', 'Drivers can accept or decline in real time'),
        ],
        accentColor: '#D97706',
      },
      {
        id: 'track',
        badge: t('onboarding.slide4Badge', 'Step 3 • Live GPS'),
        title: t('onboarding.slide4Title', 'Track Your Driver'),
        description: t(
          'onboarding.slide4Desc',
          'Follow your driver from acceptance through pickup and all the way to your destination.'
        ),
        bullets: [
          t('onboarding.slide4Bullet1', 'View driver profile, vehicle & plate details'),
          t('onboarding.slide4Bullet2', 'Follow the driver approaching your pickup point'),
          t('onboarding.slide4Bullet3', 'Track your live journey and final fare on the map'),
        ],
        accentColor: '#16A34A',
      },
      {
        id: 'explore',
        badge: t('onboarding.slide5Badge', 'All-in-One Travel'),
        title: t('onboarding.slide5Title', 'Travel & Explore'),
        description: t(
          'onboarding.slide5Desc',
          'Go beyond city rides with curated hospitality and heritage experiences across Gondar.'
        ),
        bullets: [
          t('onboarding.slide5Bullet1', 'Complete your taxi journey with digital checkout'),
          t('onboarding.slide5Bullet2', 'Book partner hotels and executive lounges'),
          t('onboarding.slide5Bullet3', 'Explore heritage tours & manage all bookings'),
        ],
        accentColor: '#7C3AED',
      },
    ],
    [t]
  );

  const completeAndContinue = useCallback(async () => {
    if (isNavigatingRef.current) return;
    isNavigatingRef.current = true;
    await markOnboardingCompleted();
    router.replace('/(auth)/login');
  }, [router]);

  const goToIndex = useCallback(
    (targetIndex: number) => {
      if (targetIndex < 0 || targetIndex >= slides.length) return;
      setCurrentIndex(targetIndex);
      flatListRef.current?.scrollToIndex({ index: targetIndex, animated: true });
    },
    [slides.length]
  );

  // Android hardware back button: step back through slides; prevent accidental app exit on slide 0
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (currentIndex > 0) {
        goToIndex(currentIndex - 1);
        return true;
      }
      return true;
    });
    return () => sub.remove();
  }, [currentIndex, goToIndex]);

  const handleMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!width) return;
      const offsetX = e.nativeEvent.contentOffset.x;
      const nextIdx = Math.round(offsetX / width);
      if (nextIdx >= 0 && nextIdx < slides.length) {
        setCurrentIndex(nextIdx);
      }
    },
    [width, slides.length]
  );

  const renderIllustration = (slideId: string) => {
    switch (slideId) {
      case 'welcome':
        return (
          <View style={[styles.illustrationCard, { backgroundColor: '#111214' }]}>
            <View style={styles.brandRing}>
              <Car size={44} color={theme.colors.primaryGold} />
            </View>
            <View style={styles.floatingChipTop}>
              <Sparkles size={14} color={theme.colors.primaryGold} />
              <Text style={styles.floatingChipTextDark}>Kings Taxi Gondar</Text>
            </View>
            <View style={styles.floatingChipBottom}>
              <ShieldCheck size={14} color="#16A34A" />
              <Text style={styles.floatingChipTextLight}>Safe & Verified</Text>
            </View>
          </View>
        );
      case 'locations':
        return (
          <View style={[styles.illustrationCard, { backgroundColor: '#EFF6FF' }]}>
            <View style={styles.routeLineRow}>
              <View style={[styles.pinBubble, { backgroundColor: '#16A34A' }]}>
                <MapPin size={24} color="#FFFFFF" />
              </View>
              <View style={styles.routeDashedLine} />
              <View style={[styles.pinBubble, { backgroundColor: '#2563EB' }]}>
                <Navigation size={24} color="#FFFFFF" />
              </View>
            </View>
            <Text style={styles.illustrationCaption}>Pickup • GPS / Map • Destination</Text>
          </View>
        );
      case 'request':
        return (
          <View style={[styles.illustrationCard, { backgroundColor: '#FFFBEB' }]}>
            <View style={styles.dispatchCenter}>
              <Radio size={36} color="#D97706" />
            </View>
            <View style={styles.dispatchRow}>
              <View style={styles.miniBadge}>
                <Car size={16} color="#111214" />
                <Text style={styles.miniBadgeText}>Available Drivers</Text>
              </View>
              <View style={styles.miniBadge}>
                <Users size={16} color="#111214" />
                <Text style={styles.miniBadgeText}>Instant Match</Text>
              </View>
            </View>
          </View>
        );
      case 'track':
        return (
          <View style={[styles.illustrationCard, { backgroundColor: '#F0FDF4' }]}>
            <View style={[styles.brandRing, { backgroundColor: '#DCFCE7' }]}>
              <Compass size={42} color="#15803D" />
            </View>
            <View style={styles.dispatchRow}>
              <View style={styles.miniBadge}>
                <CheckCircle2 size={16} color="#15803D" />
                <Text style={styles.miniBadgeText}>Driver Accepted</Text>
              </View>
              <View style={styles.miniBadge}>
                <MapPin size={16} color="#15803D" />
                <Text style={styles.miniBadgeText}>Live GPS</Text>
              </View>
            </View>
          </View>
        );
      default:
        return (
          <View style={[styles.illustrationCard, { backgroundColor: '#F5F3FF' }]}>
            <View style={styles.exploreIconsRow}>
              <View style={styles.exploreTile}>
                <Car size={26} color="#7C3AED" />
                <Text style={styles.exploreTileText}>Rides</Text>
              </View>
              <View style={styles.exploreTile}>
                <Hotel size={26} color="#7C3AED" />
                <Text style={styles.exploreTileText}>Hotels</Text>
              </View>
              <View style={styles.exploreTile}>
                <CalendarCheck size={26} color="#7C3AED" />
                <Text style={styles.exploreTileText}>Tours</Text>
              </View>
            </View>
          </View>
        );
    }
  };

  const isLastSlide = currentIndex === slides.length - 1;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topBar}>
        <Text style={styles.stepCounter} accessibilityLabel={`Step ${currentIndex + 1} of ${slides.length}`}>
          {currentIndex + 1} / {slides.length}
        </Text>
        {!isLastSlide && (
          <TouchableOpacity
            onPress={completeAndContinue}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.skip', 'Skip')}
          >
            <Text style={styles.skipText}>{t('onboarding.skip', 'Skip')}</Text>
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        ref={flatListRef}
        data={slides}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        getItemLayout={(_, index) => ({
          length: width,
          offset: width * index,
          index,
        })}
        renderItem={({ item }) => (
          <View style={[styles.slideContainer, { width }]}>
            {renderIllustration(item.id)}

            <View style={styles.badgePill}>
              <Text style={[styles.badgeText, { color: item.accentColor }]}>{item.badge}</Text>
            </View>

            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.description}>{item.description}</Text>

            <View style={styles.bulletsBox}>
              {item.bullets.map((bullet, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <View style={[styles.bulletDot, { backgroundColor: item.accentColor }]} />
                  <Text style={styles.bulletText}>{bullet}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      />

      <View style={styles.footer}>
        <View style={styles.dotsRow} accessible accessibilityLabel="Onboarding progress">
          {slides.map((s, idx) => {
            const active = idx === currentIndex;
            return (
              <View
                key={s.id}
                style={[
                  styles.dot,
                  active ? styles.dotActive : styles.dotInactive,
                ]}
              />
            );
          })}
        </View>

        <View style={styles.actionsRow}>
          {currentIndex > 0 ? (
            <TouchableOpacity
              onPress={() => goToIndex(currentIndex - 1)}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel={t('back', 'Back')}
            >
              <ChevronLeft size={18} color={theme.colors.textPrimary} />
              <Text style={styles.backBtnText}>{t('back', 'Back')}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.backPlaceholder} />
          )}

          {isLastSlide ? (
            <TouchableOpacity
              onPress={completeAndContinue}
              style={styles.primaryBtn}
              accessibilityRole="button"
              accessibilityLabel={t('onboarding.getStarted', 'Get Started')}
            >
              <Text style={styles.primaryBtnText}>{t('onboarding.getStarted', 'Get Started')}</Text>
              <ChevronRight size={18} color="#111214" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => goToIndex(currentIndex + 1)}
              style={styles.primaryBtn}
              accessibilityRole="button"
              accessibilityLabel={t('next', 'Next')}
            >
              <Text style={styles.primaryBtnText}>{t('next', 'Next')}</Text>
              <ChevronRight size={18} color="#111214" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  stepCounter: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  skipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textPrimary,
  },
  slideContainer: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
  },
  illustrationCard: {
    height: 190,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    padding: 20,
  },
  brandRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(212, 175, 55, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  floatingChipTextDark: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  floatingChipBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  floatingChipTextLight: {
    color: '#111214',
    fontSize: 11,
    fontWeight: '600',
  },
  routeLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '80%',
  },
  pinBubble: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeDashedLine: {
    flex: 1,
    height: 3,
    marginHorizontal: 10,
    backgroundColor: '#93C5FD',
    borderRadius: 2,
  },
  illustrationCaption: {
    marginTop: 16,
    fontSize: 12,
    fontWeight: '600',
    color: '#1E40AF',
  },
  dispatchCenter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  dispatchRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  miniBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  miniBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#111214',
  },
  exploreIconsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  exploreTile: {
    width: 84,
    height: 88,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  exploreTileText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4C1D95',
  },
  badgePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#F3F4F6',
    marginBottom: 10,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 25,
    fontWeight: '800',
    color: theme.colors.textPrimary,
    marginBottom: 10,
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.textSecondary,
    marginBottom: 18,
  },
  bulletsBox: {
    gap: 10,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginTop: 7,
  },
  bulletText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.textPrimary,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    paddingTop: 12,
    gap: 18,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    width: 24,
    backgroundColor: theme.colors.primaryGold,
  },
  dotInactive: {
    width: 8,
    backgroundColor: '#D1D5DB',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#F3F4F6',
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.textPrimary,
  },
  backPlaceholder: {
    width: 88,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: theme.colors.primaryGold,
    minWidth: 144,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111214',
  },
});
