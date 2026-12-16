using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CadernoAtlas.Api.Tests;

[ApiController]
[AllowAnonymous]
[Route("_test/unexpected-exception")]
public sealed class TestExceptionController : ControllerBase
{
    [HttpGet]
    public IActionResult Get()
    {
        throw new InvalidOperationException(
            "Detalhe interno que não deve ser exposto.");
    }
}
