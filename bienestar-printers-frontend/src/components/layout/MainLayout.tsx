"use client";

import React, { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navbar } from './Navbar';
import { api, SELECTED_UNIT_STORAGE_KEY } from '@/services/api';
import { useDashboardStore, type AuthorizedUnit } from '@/store/useDashboardStore';

interface MainLayoutProps {
    children: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children }) => {
    const queryClient = useQueryClient();
    const { setUnitName, setAuthorizedUnits, setSelectedUnitId } = useDashboardStore();

    useEffect(() => {
        const fetchUserInfo = async () => {
            try {
                const { data } = await api.get('/auth/me');
                const rawUnits: AuthorizedUnit[] =
                    data?.authorizedUnits || data?.internal?.authorized_units || [];

                setAuthorizedUnits(rawUnits);

                if (data?.internal?.unit_name) {
                    setUnitName(data.internal.unit_name);
                } else if (rawUnits.length > 0) {
                    setUnitName(rawUnits[0].name);
                }

                if (typeof window !== 'undefined') {
                    const storedUnitId = sessionStorage.getItem(SELECTED_UNIT_STORAGE_KEY)?.trim();
                    if (
                        rawUnits.length > 1 &&
                        storedUnitId &&
                        rawUnits.some((u) => String(u.id) === storedUnitId)
                    ) {
                        setSelectedUnitId(storedUnitId);
                    } else {
                        setSelectedUnitId('all');
                        if (storedUnitId && storedUnitId.toLowerCase() !== 'all') {
                            queryClient.invalidateQueries();
                        }
                    }
                }
            } catch (error) {
                console.error('Error fetching user info for dynamic identity:', error);
            }
        };

        fetchUserInfo();
    }, [queryClient, setUnitName, setAuthorizedUnits, setSelectedUnitId]);

    return (
        <div className="min-h-screen w-full bg-slate-50/50 text-slate-900 flex flex-col font-sans">
            <Navbar />
            <main className="flex-1 w-full mx-auto px-4 py-6 animate-in fade-in duration-500 flex flex-col min-h-0">
                {children}
            </main>
        </div>
    );
};
