import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../../auth/stores/authStore'

interface AdminRouteProps {
    children: React.ReactNode
}

export function AdminRoute({ children }: AdminRouteProps) {
    const session = useAuthStore((s) => s.session)
    const isLoading = useAuthStore((s) => s.isLoading)
    const hydrationStatus = useAuthStore((s) => s.hydrationStatus)

    if (isLoading || hydrationStatus === 'loading') {
        return (
            <div className="flex min-h-screen items-center justify-center p-6 text-base text-slate-500">
                Checking permissions...
            </div>
        )
    }

    if (!session?.user) {
        return <Navigate to="/admin/login" replace />
    }

    const isAdmin = session.user.app_metadata?.['role'] === 'admin'

    if (!isAdmin) {
        return <Navigate to="/" replace />
    }

    return <>{children}</>

}