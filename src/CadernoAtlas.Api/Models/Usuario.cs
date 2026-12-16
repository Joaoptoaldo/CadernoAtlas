using Microsoft.AspNetCore.Identity;

namespace CadernoAtlas.Api.Models;

public class Usuario : IdentityUser<Guid>
{
    public string? Nome { get; set; }
}
