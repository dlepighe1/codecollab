import { useEffect, useState } from 'react';
import { ArrowRight, Bell, Clock3, Code2, Newspaper, Terminal, Trophy, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AppLayout } from '../../components/ui/Layout';
import { normalizeAppTheme } from '../../lib/appTheme';
import { useSocket } from '../../stores/EventSocketContext';
import type { Room } from '../../types';
import { useAuth } from '../auth/hooks/useAuth';
import { THEME_STYLES } from './constants/themeStyles';
import { CollabChoiceModal } from './modals/CollabChoiceModal';
import { JoinSessionModal } from './modals/JoinSessionModal';
import { SessionSetupModal } from './modals/SessionSetupModal';

const formatTimeAgo = (timestamp: string) => {
    if (!timestamp) return 'Just now';
    const diff = Math.max(0, Date.now() - Number(timestamp));
    const minutes = Math.floor(diff / 60_000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.floor(hours / 24)} days ago`;
};

const roomAccents = ['#1763ee', '#12a99f', '#9367e9', '#e7a422'];

export const Dashboard = () => {
    const { user } = useAuth();
    const { socket, getUserSessions, checkRoomExists } = useSocket();
    const navigate = useNavigate();
    const [setupMode, setSetupMode] = useState<string | null>(null);
    const [showCollabChoice, setShowCollabChoice] = useState(false);
    const [showJoinModal, setShowJoinModal] = useState(false);
    const [collabCreateMode, setCollabCreateMode] = useState(false);
    const [recentRooms, setRecentRooms] = useState<Room[]>([]);
    const [roomsStatus, setRoomsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [roomsRequest, setRoomsRequest] = useState(0);

    const firstName = user?.name.split(' ')[0] || 'Developer';
    const theme = normalizeAppTheme(user?.dashboardTheme);
    const styles = THEME_STYLES[theme];

    useEffect(() => {
        setRoomsStatus('loading');
        getUserSessions();
        const timeout = window.setTimeout(() => setRoomsStatus((current) => current === 'loading' ? 'error' : current), 8_000);
        if (!socket) return () => window.clearTimeout(timeout);
        const onUserRoomsList = (rooms: Room[]) => {
            window.clearTimeout(timeout);
            setRecentRooms(rooms.map((room) => ({ ...room, lastActive: formatTimeAgo(room.lastActive) })));
            setRoomsStatus('ready');
        };
        socket.on('user-rooms-list', onUserRoomsList);
        return () => { window.clearTimeout(timeout); socket.off('user-rooms-list', onUserRoomsList); };
    }, [socket, getUserSessions, roomsRequest]);

    const handleSessionStart = (name: string, language: string) => {
        const routeType = setupMode ? setupMode.toLowerCase() : 'collab';
        const slug = name.replace(/[^a-zA-Z0-9 ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'room';
        const suffix = crypto.randomUUID().slice(0, 8);
        navigate(`/room/${routeType}/${slug}-${suffix}`, { state: { sessionName: name, language, isHost: true } });
        setSetupMode(null);
        setCollabCreateMode(false);
    };

    const handleJoinSession = async (code: string) => {
        if (!(await checkRoomExists(code))) throw new Error('Room not found');
        navigate(`/room/collab/${code}`, { state: { sessionName: `Room: ${code}`, language: 'javascript', isHost: false } });
        setShowJoinModal(false);
    };

    return (
        <AppLayout>
            <div className="launch-page flex-1 overflow-y-auto">
                <div className="launch-aura" aria-hidden="true" />
                <div className="launch-shell">
                    <header className="launch-heading">
                        <p className="launch-kicker">Your workspace</p>
                        <h1>Ready when you are, {firstName}.</h1>
                        <p>Choose a space and keep your momentum.</p>
                    </header>

                    <section aria-labelledby="start-heading" className="launch-ribbon">
                        <h2 id="start-heading" className="sr-only">Start coding</h2>
                        <button type="button" onClick={() => setSetupMode('Playground')} className="launch-action launch-playground">
                            <span className="launch-action-icon"><Terminal aria-hidden="true" /></span>
                            <span className="launch-action-copy"><strong>Playground</strong><small>Code solo, try out ideas.</small></span>
                            <ArrowRight className="launch-action-arrow" aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => setShowCollabChoice(true)} className="launch-action launch-collab">
                            <span className="launch-action-icon"><Users aria-hidden="true" /></span>
                            <span className="launch-action-copy"><strong>Collab room</strong><small>Create or join a room to code with peers.</small></span>
                            <ArrowRight className="launch-action-arrow" aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => navigate('/challenges')} className="launch-action launch-challenges">
                            <span className="launch-action-icon"><Trophy aria-hidden="true" /></span>
                            <span className="launch-action-copy"><strong>Challenges</strong><small>Solve problems and improve skills.</small></span>
                            <ArrowRight className="launch-action-arrow" aria-hidden="true" />
                        </button>
                    </section>

                    <div className="launch-content-grid">
                        <section aria-labelledby="rooms-heading" className="launch-panel launch-rooms-panel">
                            <div className="launch-panel-heading">
                                <div><h2 id="rooms-heading"><Clock3 aria-hidden="true" /> Recent rooms</h2><p>Pick up where you left off.</p></div>
                                <span>{recentRooms.length} saved</span>
                            </div>

                            {roomsStatus === 'loading' ? (
                                <div className="launch-empty" role="status" aria-live="polite"><span className="launch-loader" aria-hidden="true" /><h3>Loading your rooms</h3><p>Reconnecting your workspace history.</p></div>
                            ) : roomsStatus === 'error' ? (
                                <div className="launch-empty" role="alert"><Clock3 aria-hidden="true" /><h3>Room history is taking too long</h3><p>Check the connection, then try again.</p><button type="button" onClick={() => setRoomsRequest((value) => value + 1)}>Try again</button></div>
                            ) : recentRooms.length === 0 ? (
                                <div className="launch-empty"><Code2 aria-hidden="true" /><h3>No recent rooms yet</h3><p>Your next Playground or Collab room will appear here.</p></div>
                            ) : (
                                <div className="launch-room-list">
                                    {recentRooms.slice(0, 6).map((room, index) => (
                                        <button type="button" key={room.id} onClick={() => navigate(`/room/${room.type.toLowerCase()}/${room.id}`, { state: { sessionName: room.name, language: room.language } })} className="launch-room-row">
                                            <span className="launch-room-mark" style={{ backgroundColor: roomAccents[index % roomAccents.length] }} aria-hidden="true" />
                                            <span className="launch-room-name"><strong>{room.name}</strong><small>{room.type}</small></span>
                                            <span className="launch-room-language">{room.language}</span>
                                            <span className="launch-room-time">{room.lastActive}</span>
                                            <ArrowRight aria-hidden="true" />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </section>

                        <aside className="launch-side-rail" aria-label="Updates">
                            <section className="launch-panel launch-update-panel">
                                <div className="launch-panel-heading compact"><h2><Bell aria-hidden="true" /> Notifications</h2></div>
                                <div className="launch-update-empty"><span className="status-dot" />You're all caught up.</div>
                            </section>
                            <section className="launch-panel launch-update-panel">
                                <div className="launch-panel-heading compact"><h2><Newspaper aria-hidden="true" /> Platform news</h2></div>
                                <article className="launch-news-item"><span className="news-mark purple" /><div><strong>Challenge workbench is ready</strong><p>Practice community problems from one focused view.</p></div></article>
                                <article className="launch-news-item"><span className="news-mark blue" /><div><strong>Your workspace, your light</strong><p>Switch the signed-in experience between light and dark.</p></div></article>
                            </section>
                        </aside>
                    </div>
                </div>
            </div>

            {setupMode && <SessionSetupModal type={setupMode} onClose={() => setSetupMode(null)} onConfirm={handleSessionStart} styles={styles} />}
            {showCollabChoice && <CollabChoiceModal onClose={() => setShowCollabChoice(false)} onCreate={() => { setShowCollabChoice(false); setCollabCreateMode(true); }} onJoin={() => { setShowCollabChoice(false); setShowJoinModal(true); }} styles={styles} />}
            {collabCreateMode && <SessionSetupModal type="Collab" onClose={() => setCollabCreateMode(false)} onConfirm={handleSessionStart} onBack={() => { setCollabCreateMode(false); setShowCollabChoice(true); }} styles={styles} />}
            {showJoinModal && <JoinSessionModal onClose={() => setShowJoinModal(false)} onJoin={handleJoinSession} onBack={() => { setShowJoinModal(false); setShowCollabChoice(true); }} styles={styles} />}
        </AppLayout>
    );
};
