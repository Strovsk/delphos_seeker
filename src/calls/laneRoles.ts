import type { CallFunction, CallModule } from './callTreeTypes'
import { roleText } from './modules'

const roleGroups = [
  ['route', 'command'],
  ['page', 'api-route'],
  ['layout'],
  ['middleware', 'guard', 'pipe', 'interceptor', 'filter', 'exception-filter', 'decorator'],
  ['controller', 'gateway'],
  ['form-request', 'request', 'dto'],
  ['job', 'listener', 'saga', 'bus'],
  ['use-case', 'server-action'],
  ['component', 'view', 'index'],
  ['context', 'provider', 'store'],
  ['hook'],
  ['action', 'service', 'query', 'adapter', 'factory', 'policy'],
  ['contract', 'port'],
  ['repository'],
  ['presenter', 'resource', 'mapper', 'response'],
  ['entity', 'model', 'value-object', 'enum', 'cast', 'trait'],
  ['event', 'notification', 'exception'],
  ['util', 'constant', 'config', 'type', 'style', 'translation', 'module', 'migration', 'seeder', 'mock']
]

const orderOfRole = new Map(roleGroups.flatMap((roles, order) => roles.map((role) => [role, order] as const)))

export interface LaneRole {
  order: number
  name: string
}

export function laneRoleOf(functions: CallFunction[], module: CallModule): LaneRole | null {
  const roles = functions.flatMap((item) => {
    const role = item.roles[module]
    return role ? [{ order: orderOfRole.get(role) ?? roleGroups.length, name: roleText(item, module) }] : []
  })
  return roles.sort((one, other) => one.order - other.order)[0] ?? null
}
