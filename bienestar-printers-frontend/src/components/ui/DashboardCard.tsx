import React from 'react';
import { cn } from '@/lib/utils';

interface DashboardCardProps {
    children: React.ReactNode;
    className?: string;
    minHeight?: string;
}

export const DashboardCard: React.FC<DashboardCardProps> = ({
    children,
    className,
    minHeight = 'min-h-[360px]',
}) => {
    return (
        <div
            className={cn(
                'h-full bg-white rounded-2xl',
                'border border-slate-200/80',
                'shadow-sm',
                'p-5 md:p-6 flex flex-col relative',
                'transition-shadow duration-200 hover:shadow-md',
                minHeight,
                className,
            )}
        >
            <div className="relative z-10 flex-1 flex flex-col w-full min-h-0">
                {children}
            </div>
        </div>
    );
};
