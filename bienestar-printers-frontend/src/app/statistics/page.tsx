"use client";

import { Sidebar } from "@/components/layout/Sidebar";
import { GeneralStatsWidget } from "@/components/dashboard/GeneralStatsWidget";
import { PrinterHistoryWidget } from "@/components/dashboard/PrinterHistoryWidget";
import { TopPrintingVolumeWidget } from "@/components/toner/TopPrintingVolumeWidget";

export default function StatisticsPage() {
    return (
        <div className="flex flex-col h-[calc(100vh-3.75rem)]">
            <div className="flex flex-1 overflow-hidden gap-4 md:gap-6 relative p-3 md:p-4">
                <Sidebar />
                <div className="flex-1 overflow-y-auto custom-scrollbar w-full">
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 min-h-full">
                        <div className="lg:col-span-2 flex flex-col gap-4 md:gap-6 items-stretch">
                            <div className="flex-1">
                                <GeneralStatsWidget />
                            </div>
                            <div className="flex-1">
                                <PrinterHistoryWidget />
                            </div>
                        </div>
                        <div className="lg:col-span-1 flex flex-col gap-4 md:gap-6 h-full">
                            <TopPrintingVolumeWidget />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
