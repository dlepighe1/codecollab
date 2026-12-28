
import React, { useEffect } from 'react';
import { useParams, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Workspace } from '../features/workspace/WorkspaceLayout';
import { RoomType } from '../types';

export const RoomPage = () => {
    const { type, roomId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();

    // Default values if navigated directly without setting up
    const { sessionName, language } = location.state || { sessionName: 'Untitled Session', language: 'javascript' };

    // Simple validation of room type
    const isValidType = (t: string | undefined): t is string => {
        return ['playground', 'collab', 'interview', 'challenge'].includes(t || '');
    };

    useEffect(() => {
        if (isValidType(type) && !roomId) {
            // Generate a random ID if none exists in URL and redirect
            const newId = `room-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
            navigate(`/room/${type}/${newId}`, { replace: true, state: { sessionName, language } });
        }
    }, [type, roomId, navigate, sessionName, language]);

    if (!isValidType(type)) {
        return <Navigate to="/dashboard" />;
    }

    if (!roomId) {
        return <div className="h-screen w-full bg-[#0f172a] flex items-center justify-center text-white">Initializing Room...</div>;
    }

    if (type === 'challenge') return <Navigate to={roomId === 'two-sum' ? '/challenges/two-sum' : '/challenges'} replace />;

    const roomTypeMap: Record<string, RoomType> = {
        playground: 'Playground',
        collab: 'Collab',
        interview: 'Interview',
        challenge: 'Challenge'
    };

    // No AppLayout wrapper here, Workspace handles its own layout
    return (
        <Workspace
            key={roomId}
            mode={roomTypeMap[type!]}
            sessionName={sessionName}
            language={language}
            roomId={roomId}
        />
    );
};
