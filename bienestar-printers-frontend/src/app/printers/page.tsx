"use client";

import { Sidebar } from "@/components/layout/Sidebar";
import { PrinterDetailWidget } from "@/components/dashboard/PrinterDetailWidget";

export default function PrintersPage() {
    return (
        <div className="flex flex-col h-[calc(100vh-3.75rem)]">
            <div className="flex flex-1 overflow-hidden gap-4 md:gap-6 relative p-3 md:p-4">
                <Sidebar />
                <div className="flex-1 flex flex-col overflow-y-auto custom-scrollbar w-full">
                    <div className="min-h-full">
                        <PrinterDetailWidget />
                    </div>
                </div>
            </div>
        </div>
    );
}
