import React, { useEffect, useState } from 'react';
import { Image, ImageProps } from 'react-native';

interface SmartImageProps extends Omit<ImageProps, 'source'> {
  uri: string | null;
  fallbackUri?: string | null;
}

export const SmartImage: React.FC<SmartImageProps> = ({
  uri,
  fallbackUri,
  onError,
  ...rest
}) => {
  const [currentUri, setCurrentUri] = useState<string | null>(uri);
  const [triedFallback, setTriedFallback] = useState(false);

  useEffect(() => {
    setCurrentUri(uri);
    setTriedFallback(false);
  }, [uri]);

  if (!currentUri) return null;

  return (
    <Image
      {...rest}
      source={{ uri: currentUri }}
      onError={(e) => {
        if (!triedFallback && fallbackUri && fallbackUri !== currentUri) {
          setTriedFallback(true);
          setCurrentUri(fallbackUri);
        }
        onError?.(e);
      }}
    />
  );
};
