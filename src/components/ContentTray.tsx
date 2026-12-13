import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  NormalizedCard,
  NormalizedTray,
  parsePaginatedItems,
} from '../api/bffParser';
import { bffClient } from '../api/client';
import { useSession } from '../state/SessionContext';
import { NavigationActionHandler } from '../navigation/types';
import { SmartImage } from './SmartImage';
import { theme } from '../theme';

interface ContentTrayProps {
  tray: NormalizedTray;
  onAction: NavigationActionHandler;
}

export const ContentTray: React.FC<ContentTrayProps> = ({ tray, onAction }) => {
  const { config, setSessionSnapshot } = useSession();
  const [items, setItems] = useState<NormalizedCard[]>(tray.items);
  const [nextTrayUrl, setNextTrayUrl] = useState<string | undefined>(tray.nextTrayUrl);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    setItems(tray.items);
    setNextTrayUrl(tray.nextTrayUrl);
  }, [tray]);

  const handleLoadMoreCards = async () => {
    if (loadingMore || !nextTrayUrl) return;
    try {
      setLoadingMore(true);
      const res = await bffClient.request(nextTrayUrl, { method: 'GET' });
      setSessionSnapshot(res.session);
      const parsed = parsePaginatedItems(res.data, config.domain);
      if (parsed.cards.length > 0) {
        setItems((prev) => [...prev, ...parsed.cards]);
      }
      setNextTrayUrl(parsed.nextUrl);
    } catch {
      setNextTrayUrl(undefined);
    } finally {
      setLoadingMore(false);
    }
  };

  if (!items || items.length === 0) return null;

  const renderCard = ({ item }: { item: NormalizedCard }) => {
    const isLandscape = item.aspect === 'landscape';
    const cardStyle = isLandscape ? styles.landscapeCard : styles.portraitCard;
    const imgStyle = isLandscape ? styles.landscapeImg : styles.portraitImg;

    return (
      <TouchableOpacity
        style={cardStyle}
        activeOpacity={0.82}
        onPress={() => onAction(item.action, item.title)}
      >
        <View style={[styles.imageFrame, imgStyle]}>
          {item.imageUrl ? (
            <SmartImage
              uri={item.imageUrl}
              fallbackUri={item.fallbackImageUrl}
              style={styles.fullImg}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.fullImg, styles.placeholder]}>
              <Text style={styles.placeholderText} numberOfLines={2}>
                {item.title}
              </Text>
            </View>
          )}

          {item.isLive ? (
            <View style={styles.liveChip}>
              <Text style={styles.liveChipText}>LIVE</Text>
            </View>
          ) : null}

          {item.calloutBadge && tray.layout !== 'top10' ? (
            <View style={styles.calloutChip}>
              <Text style={styles.calloutChipText}>{item.calloutBadge}</Text>
            </View>
          ) : null}

          {item.duration ? (
            <View style={styles.durationChip}>
              <Text style={styles.durationChipText}>{item.duration}</Text>
            </View>
          ) : null}

          {tray.layout === 'top10' && item.rankIndex ? (
            <View style={styles.rankBadge}>
              <Text style={styles.rankText}>{item.rankIndex}</Text>
            </View>
          ) : null}

          {tray.layout === 'cw' && typeof item.progressRatio === 'number' ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.round(item.progressRatio * 100)}%` },
                ]}
              />
            </View>
          ) : null}
        </View>

        {isLandscape || tray.layout === 'cw' ? (
          <View style={styles.captionBox}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {item.title}
            </Text>
            {item.subtitle ? (
              <Text style={styles.cardSub} numberOfLines={1}>
                {item.subtitle}
              </Text>
            ) : null}
          </View>
        ) : null}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.trayContainer}>
      <View style={styles.headerRow}>
        <Text style={styles.trayTitle} numberOfLines={1}>
          {tray.title}
        </Text>
        {tray.viewAllAction && tray.viewAllAction.kind !== 'none' ? (
          <TouchableOpacity
            style={styles.viewAllBtn}
            onPress={() => onAction(tray.viewAllAction!, tray.title)}
          >
            <Text style={styles.viewAllText}>View All</Text>
            <Ionicons name="chevron-forward" size={14} color={theme.accent} />
          </TouchableOpacity>
        ) : null}
      </View>

      <FlatList
        horizontal
        data={items}
        keyExtractor={(it, idx) => `${tray.id}-${it.id}-${idx}`}
        renderItem={renderCard}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onEndReached={handleLoadMoreCards}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.loaderBox}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : undefined
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  trayContainer: {
    marginBottom: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  trayTitle: {
    color: theme.text,
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewAllText: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  loaderBox: {
    width: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  portraitCard: {
    width: 126,
  },
  landscapeCard: {
    width: 210,
  },
  imageFrame: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: theme.surfaceAlt,
    position: 'relative',
  },
  portraitImg: {
    width: 126,
    height: 186,
  },
  landscapeImg: {
    width: 210,
    height: 118,
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  placeholderText: {
    color: theme.textMuted,
    fontSize: 12,
    textAlign: 'center',
  },
  liveChip: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: theme.live,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  liveChipText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  calloutChip: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: 'rgba(11,14,20,0.85)',
    borderWidth: 1,
    borderColor: theme.gold,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  calloutChipText: {
    color: theme.gold,
    fontSize: 9,
    fontWeight: '800',
  },
  durationChip: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(11,14,20,0.86)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  durationChipText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
  rankBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: 'rgba(11,14,20,0.85)',
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  rankText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
  },
  progressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: theme.accent,
  },
  captionBox: {
    marginTop: 6,
    gap: 2,
  },
  cardTitle: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '600',
  },
  cardSub: {
    color: theme.textMuted,
    fontSize: 11,
  },
});
