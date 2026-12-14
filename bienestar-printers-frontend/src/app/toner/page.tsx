"use client";

import React, { useState } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TonerManagementReport } from "@/components/toner/TonerManagementReport";
import { TonerOperationalAlerts } from "@/components/toner/TonerOperationalAlerts";
import { BarChart3, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export default function TonerPage() {
    const [activeTab, setActiveTab] = useState<'gerencial' | 'operativo'>('gerencial');

    return (
        <div className="flex flex-col h-[calc(100vh-3.75rem)]">
            <div className="flex flex-1 overflow-hidden gap-4 md:gap-6 relative p-3 md:p-4">
                <Sidebar />
                <div className="flex-1 flex flex-col gap-4 overflow-y-auto custom-scrollbar w-full">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setActiveTab('gerencial')}
                            className={cn(
                                "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors",
                                activeTab === 'gerencial'
                                    ? "bg-white text-guinda-800 shadow-sm"
                                    : "text-slate-500 hover:text-slate-700",
                            )}
                        >
                            <BarChart3 className="w-4 h-4" />
                            Consumo de cartuchos
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('operativo')}
                            className={cn(
                                "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors",
                                activeTab === 'operativo'
                                    ? "bg-white text-guinda-800 shadow-sm"
                                    : "text-slate-500 hover:text-slate-700",
                            )}
                        >
                            <ShieldAlert className="w-4 h-4" />
                            Alertas y suministros
                        </button>
                    </div>

                    <div className="flex-1">
                        {activeTab === 'gerencial' ? (
                            <TonerManagementReport />
                        ) : (
                            <TonerOperationalAlerts />
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
