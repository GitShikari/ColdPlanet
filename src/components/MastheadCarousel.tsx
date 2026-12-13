import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { NormalizedMastheadItem } from '../api/bffParser';
import { NavigationActionHandler } from '../navigation/types';
import { SmartImage } from './SmartImage';
import { theme } from '../theme';

interface MastheadCarouselProps {
  items: NormalizedMastheadItem[];
  onAction: NavigationActionHandler;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export const MastheadCarousel: React.FC<MastheadCarouselProps> = ({ items, onAction }) => {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const cardWidth = Math.min(SCREEN_WIDTH, 960);

  useEffect(() => {
    if (items.length <= 1) return;
    const id = setInterval(() => {
      setActiveIndex((prev) => {
        const next = (prev + 1) % items.length;
        scrollRef.current?.scrollTo({ x: next * cardWidth, animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(id);
  }, [items.length, cardWidth]);

  if (!items || items.length === 0) return null;

  return (
    <View style={styles.wrapper}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / cardWidth);
          setActiveIndex(idx);
        }}
      >
        {items.map((item) => (
          <View key={item.id} style={[styles.slide, { width: cardWidth }]}>
            {item.heroImageUrl ? (
              <SmartImage
                uri={item.heroImageUrl}
                fallbackUri={item.fallbackHeroImageUrl}
                style={styles.heroImage}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.heroImage, styles.placeholder]} />
            )}

            <LinearGradient
              colors={['rgba(11,14,20,0.05)', 'rgba(11,14,20,0.72)', '#0B0E14']}
              style={styles.gradient}
            />

            <View style={styles.overlayContent}>
              <View style={styles.badgeRow}>
                {item.isLive ? (
                  <View style={styles.liveBadge}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveText}>LIVE</Text>
                  </View>
                ) : null}
                {item.callout ? (
                  <View style={styles.calloutBadge}>
                    <Text style={styles.calloutText}>{item.callout}</Text>
                  </View>
                ) : null}
              </View>

              {item.titleCutoutUrl ? (
                <SmartImage
                  uri={item.titleCutoutUrl}
                  fallbackUri={item.fallbackTitleCutoutUrl}
                  style={styles.cutout}
                  resizeMode="contain"
                />
              ) : (
                <Text style={styles.title} numberOfLines={2}>
                  {item.title}
                </Text>
              )}

              {item.tags.length > 0 ? (
                <Text style={styles.tags} numberOfLines={1}>
                  {item.tags.join('  •  ')}
                </Text>
              ) : null}

              {item.description ? (
                <Text style={styles.desc} numberOfLines={2}>
                  {item.description}
                </Text>
              ) : null}

              <View style={styles.ctaRow}>
                <TouchableOpacity
                  style={styles.watchBtn}
                  activeOpacity={0.85}
                  onPress={() => onAction(item.watchAction, item.title)}
                >
                  <Ionicons name="play" size={16} color="#fff" />
                  <Text style={styles.watchBtnText}>{item.ctaLabel}</Text>
                </TouchableOpacity>

                {item.detailAction.kind !== 'none' ? (
                  <TouchableOpacity
                    style={styles.detailBtn}
                    activeOpacity={0.85}
                    onPress={() => onAction(item.detailAction, item.title)}
                  >
                    <Ionicons name="information-circle-outline" size={18} color={theme.text} />
                    <Text style={styles.detailBtnText}>Details</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </View>
        ))}
      </ScrollView>

      {items.length > 1 ? (
        <View style={styles.dots}>
          {items.map((it, idx) => (
            <View
              key={it.id + '-' + idx}
              style={[styles.dot, idx === activeIndex ? styles.dotActive : null]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 14,
    alignItems: 'center',
  },
  slide: {
    height: 360,
    position: 'relative',
    justifyContent: 'flex-end',
  },
  heroImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  placeholder: {
    backgroundColor: theme.surfaceAlt,
  },
  gradient: {
    ...StyleSheet.absoluteFill,
  },
  overlayContent: {
    paddingHorizontal: 18,
    paddingBottom: 20,
    gap: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.live,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
  },
  liveText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  calloutBadge: {
    backgroundColor: 'rgba(37, 99, 235, 0.25)',
    borderWidth: 1,
    borderColor: theme.accent,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  calloutText: {
    color: theme.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  cutout: {
    width: 210,
    height: 64,
    alignSelf: 'flex-start',
  },
  title: {
    color: theme.text,
    fontSize: 24,
    fontWeight: '800',
  },
  tags: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  desc: {
    color: theme.textMuted,
    fontSize: 13,
    lineHeight: 18,
    maxWidth: 520,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  watchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  watchBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  detailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  detailBtnText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '600',
  },
  dots: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.border,
  },
  dotActive: {
    width: 18,
    backgroundColor: theme.accent,
  },
});
