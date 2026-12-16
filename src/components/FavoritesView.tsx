import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLibrary } from '../contexts/LibraryContext';
import { useUserData } from '../contexts/UserDataContext';
import SongList from './SongList';
import { SongMeta } from '../../shared/songTypes';
import FavoritesIcon from '../assets/icons/favorites.svg';

interface FavoritesViewProps {
    onOpenLyrics?: (song: SongMeta) => void;
}

const FavoritesView: React.FC<FavoritesViewProps> = ({ onOpenLyrics }) => {
    const { t } = useTranslation();
    const { getSongById } = useLibrary();
    const { favorites, reorderFavoriteSongs } = useUserData();

    const favoriteSongs = useMemo(() => {
        return favorites
            .map(id => getSongById(id))
            .filter((song): song is SongMeta => song !== undefined && song.type !== 'BGM');
    }, [favorites, getSongById]);

    return (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column', color: 'var(--n-ffffff)', padding: '32px' }}>
            <div style={{ marginBottom: '20px', flexShrink: 0 }}>
                <h1 style={{ margin: '0 0 10px 0', fontSize: '28px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <img src={FavoritesIcon} alt="" style={pageTitleIconStyle} />
                    {t('songManagement.favoritesTitle')}
                </h1>
                <div style={{ fontSize: '14px', color: 'var(--n-888888)' }}>
                    {t('songManagement.favoritesDescription')}
                </div>
            </div>

            <div style={{ flex: 1, overflow: 'hidden' }}>
                <SongList
                    songs={favoriteSongs}
                    context="favorites"
                    listKey="favorites"
                    listName={t('songManagement.favoritesTitle')}
                    onEditLyrics={onOpenLyrics}
                    emptyMessage={t('songManagement.favoritesEmpty')}
                    onReorder={(visibleSongIds, fromIndex, toIndex) =>
                        reorderFavoriteSongs(visibleSongIds, fromIndex, toIndex)
                    }
                />
            </div>
        </div>
    );
};

const pageTitleIconStyle: React.CSSProperties = {
    width: '26px',
    height: '26px',
    filter: 'brightness(0) invert(1)',
    opacity: 0.9,
    flexShrink: 0,
};

export default FavoritesView;
