import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { User, Mail, Calendar } from 'lucide-react';

interface UserProfileCardProps {
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    status?: 'active' | 'inactive' | 'suspended';
    created_at: string;
    updated_at: string;
  };
}

const STATUS_BADGE_CONFIG: Record<
  NonNullable<UserProfileCardProps['user']['status']>,
  { label: string; className: string }
> = {
  active: {
    label: 'Active',
    className: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
  },
  suspended: {
    label: 'Suspended',
    className: 'bg-red-400/10 text-red-600 dark:text-red-400 border-red-400/30',
  },
  inactive: {
    label: 'Inactive',
    className: 'bg-slate-400/10 text-slate-600 dark:text-slate-400 border-slate-400/30',
  },
};

export const UserProfileCard: React.FC<UserProfileCardProps> = ({ user }) => {
  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  return (
    <Card className="border-border bg-card border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <User className="h-5 w-5" />
          Profile Information
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          {/* Basic Information */}
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-muted-foreground">Name</label>
              <p className="text-base font-semibold">{user.name}</p>
            </div>

            <div>
              <label className="text-sm font-medium text-muted-foreground">Email</label>
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <p className="text-base">{user.email}</p>
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-muted-foreground">Role</label>
              <div className="mt-1">
                <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>
                  {user.role === 'admin' ? 'Administrator' : 'User'}
                </Badge>
              </div>
            </div>
          </div>

          {/* Account Information */}
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-muted-foreground">Account Status</label>
              <div className="mt-1">
                <Badge
                  variant="outline"
                  className={STATUS_BADGE_CONFIG[user.status ?? 'active'].className}
                >
                  {STATUS_BADGE_CONFIG[user.status ?? 'active'].label}
                </Badge>
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-muted-foreground">Created</label>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <p className="text-base">{formatDate(user.created_at)}</p>
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-muted-foreground">Last Updated</label>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <p className="text-base">{formatDate(user.updated_at)}</p>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};