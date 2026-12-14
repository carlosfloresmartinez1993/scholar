// Tesorería · la franja con los datos del alumno (versión compacta de su ficha).
import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Campus, Group, PlanEnrollment, PlanVersion, Program, Rvoe, Student } from "@/api/types";
import { formatMoney } from "@/lib/format";
import { StudentAvatar } from "@/components/student-avatar";
import { StudentStatusBadge } from "@/components/student-status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

// --- Identity strip (compact version of the alumnos/$id header) ----------------------

export function StudentStrip({
  student,
  balance,
  onChange,
}: {
  student: Student;
  balance?: number;
  onChange: () => void;
}) {
  const { data: campuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
  });
  const { data: enrollments } = useQuery({
    queryKey: queryKeys.planEnrollments(student.id),
    queryFn: () => api<PlanEnrollment[]>(`/students/${student.id}/plan-enrollments`),
  });
  const { data: planVersions } = useQuery({
    queryKey: queryKeys.planVersions(),
    queryFn: () => api<PlanVersion[]>("/catalog/plan-versions"),
  });
  const { data: rvoes } = useQuery({
    queryKey: queryKeys.rvoes(),
    queryFn: () => api<Rvoe[]>("/catalog/rvoes"),
  });
  const { data: programs } = useQuery({
    queryKey: queryKeys.programs,
    queryFn: () => api<Program[]>("/catalog/programs"),
  });
  // the group they really are in: the active one of the highest cuatrimestre
  const { data: currentGroup } = useQuery({
    queryKey: [...queryKeys.groupEnrollments(student.id), "current"],
    queryFn: () => api<Group | null>(`/students/${student.id}/current-group`),
  });

  const campusName = campuses?.find((c) => c.id === student.campus_id)?.name;
  const activePlan =
    enrollments?.find((e) => e.status === "inscrito") ?? enrollments?.[0];
  const programName = useMemo(() => {
    if (!activePlan) return null;
    const pv = planVersions?.find((v) => v.id === activePlan.plan_version_id);
    const rvoe = rvoes?.find((r) => r.id === pv?.rvoe_id);
    return programs?.find((p) => p.id === rvoe?.program_id)?.name ?? null;
  }, [activePlan, planVersions, rvoes, programs]);

  const facts = [
    campusName,
    programName ?? "Sin plan",
    currentGroup ? `Grupo ${currentGroup.code}` : "Sin grupo",
  ].filter(Boolean) as string[];

  return (
    <Card className="rounded-md">
      <CardContent className="flex flex-wrap items-center gap-5 p-5">
        <StudentAvatar
          studentId={student.id}
          name={student.full_name}
          hasPhoto={student.has_photo}
          className="size-16 text-xl"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/alumnos/$studentId"
              params={{ studentId: student.id }}
              className="text-xl font-bold hover:underline"
            >
              {student.full_name}
            </Link>
            <StudentStatusBadge status={student.status} />
          </div>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <span data-numeric className="font-semibold text-foreground">
              {student.enrollment_number}
            </span>
            {facts.map((f) => (
              <span key={f} className="flex items-center gap-x-2">
                <span aria-hidden>·</span>
                {f}
              </span>
            ))}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Saldo
          </p>
          <p
            data-numeric
            className={
              "text-2xl font-bold " +
              (balance != null && balance > 0 ? "text-red-600" : "text-emerald-600")
            }
          >
            {formatMoney(balance)}
          </p>
        </div>
        <Button variant="outline" onClick={onChange}>
          Cambiar alumno
        </Button>
      </CardContent>
    </Card>
  );
}
