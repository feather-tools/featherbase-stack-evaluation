import '@adonisjs/inertia/types'

import type React from 'react'
import type { Prettify } from '@adonisjs/core/types/common'

type ExtractProps<T> =
  T extends React.FC<infer Props>
    ? Prettify<Omit<Props, 'children'>>
    : T extends React.Component<infer Props>
      ? Prettify<Omit<Props, 'children'>>
      : never

declare module '@adonisjs/inertia/types' {
  export interface InertiaPages {
    'auth/login': ExtractProps<(typeof import('../../inertia/pages/auth/login.tsx'))['default']>
    'errors/not_found': ExtractProps<(typeof import('../../inertia/pages/errors/not_found.tsx'))['default']>
    'errors/server_error': ExtractProps<(typeof import('../../inertia/pages/errors/server_error.tsx'))['default']>
    'imports/index': ExtractProps<(typeof import('../../inertia/pages/imports/index.tsx'))['default']>
    'imports/new': ExtractProps<(typeof import('../../inertia/pages/imports/new.tsx'))['default']>
    'imports/show': ExtractProps<(typeof import('../../inertia/pages/imports/show.tsx'))['default']>
    'modules/index': ExtractProps<(typeof import('../../inertia/pages/modules/index.tsx'))['default']>
    'settings/profile': ExtractProps<(typeof import('../../inertia/pages/settings/profile.tsx'))['default']>
    'tables/show': ExtractProps<(typeof import('../../inertia/pages/tables/show.tsx'))['default']>
    'trash/index': ExtractProps<(typeof import('../../inertia/pages/trash/index.tsx'))['default']>
  }
}
