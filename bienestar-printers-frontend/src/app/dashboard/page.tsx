"use client";

import { UnitStatusWidget } from "@/components/dashboard/UnitStatusWidget";
import { GeneralStatsWidget } from "@/components/dashboard/GeneralStatsWidget";
import { TonerUnitStatsWidget } from "@/components/toner/TonerUnitStatsWidget";
import { TopConsumersWidget } from "@/components/dashboard/TopConsumersWidget";
import { AttentionPrintersWidget } from "@/components/dashboard/AttentionPrintersWidget";

export default function DashboardPage() {
    return (
        <div className="flex flex-col lg:flex-row lg:items-start gap-8 w-full min-w-0">
            {/* Izquierda: estado + alertas (no estira la derecha) */}
            <aside className="w-full lg:w-[360px] xl:w-[400px] shrink-0 flex flex-col gap-6">
                <UnitStatusWidget />
                <AttentionPrintersWidget />
            </aside>

            {/* Derecha: gráficas con altura propia */}
            <section className="flex-1 min-w-0 flex flex-col gap-8">
                <GeneralStatsWidget />

                <div className="grid grid-cols-1 xl:grid-cols-5 gap-8">
                    <div className="xl:col-span-3 h-[420px]">
                        <TonerUnitStatsWidget />
                    </div>
                    <div className="xl:col-span-2 h-[420px]">
                        <TopConsumersWidget />
                    </div>
                </div>
            </section>
        </div>
    );
}
