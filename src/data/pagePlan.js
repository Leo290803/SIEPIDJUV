export const PAGE_SIZES = [10, 25, 50];

export function pagePlan(route, filters = {}, offset = 0, pageSize = 10) {
  const schoolId = route.schoolId;
  const role = {Atletas:'athlete','Comissão técnica':'staff',Responsáveis:'responsible'}[route.page];
  const mode = role ? 'people' : ['Inscrições','Minhas inscrições'].includes(route.page) ? 'registrations' : route.page === 'Visão geral' ? 'dashboard' : route.page === 'Notificações' ? 'notifications' : 'light';
  const schoolRegistrations = mode === 'registrations' && (route.area === 'escola' || route.schoolContext);
  return {mode,role,schoolId:schoolId || (mode==='registrations' ? filters.schoolId || undefined : undefined),filters:{...filters,...(schoolRegistrations ? {excludeCancelled:true,browseRegistrations:true} : {}),status:filters.status || (role === 'responsible' ? 'Todos' : role ? 'active' : route.area === 'secretaria' && mode === 'registrations' && !schoolRegistrations ? 'submitted' : 'all')},offset,limit:PAGE_SIZES.includes(pageSize) ? pageSize : 10,
    detailId:mode==='people' ? route.recordId : mode==='registrations' ? route.registrationId : null,
    edit:mode==='registrations' && ['newRegistration','editRegistration'].includes(route.action)};
}
